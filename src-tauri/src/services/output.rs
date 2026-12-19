//! Each job owns an empty directory on the destination volume. Never give
//! either program a path that could already contain a user's work.
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tempfile::{TempDir, TempPath};

pub struct Output(TempDir);

impl Output {
    pub fn new(dir: &Path) -> Result<Self, String> {
        if !dir.is_absolute() {
            return Err("Choose an absolute output folder.".into());
        }
        fs::create_dir_all(dir).map_err(|e| format!("Could not create output folder: {e}"))?;
        let mut builder = tempfile::Builder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(fs::Permissions::from_mode(0o700));
        }
        builder
            .prefix(".ydt-")
            .tempdir_in(dir)
            .map(Self)
            .map_err(|e| format!("Cannot write to output folder: {e}"))
    }

    pub fn dir(&self) -> &Path {
        self.0.path()
    }

    pub fn publish(&self, file: &Path) -> Result<PathBuf, String> {
        let meta = file
            .symlink_metadata()
            .map_err(|e| format!("No output produced: {e}"))?;
        if file.parent() != Some(self.dir()) || !meta.is_file() || meta.len() == 0 {
            return Err("The tool did not produce a valid output file.".into());
        }
        let parent = self.dir().parent().ok_or("Invalid output directory")?;
        let stem = file
            .file_stem()
            .ok_or("Missing filename")?
            .to_string_lossy();
        let ext = file
            .extension()
            .ok_or("Missing extension")?
            .to_string_lossy();
        let mut source = TempPath::try_from_path(file).map_err(|e| e.to_string())?;
        for n in 1..=9999 {
            let dest = if n == 1 {
                parent.join(file.file_name().unwrap())
            } else {
                parent.join(format!("{stem} ({n}).{ext}"))
            };
            match source.persist_noclobber(&dest) {
                Ok(()) => return Ok(dest),
                Err(e) if e.error.kind() == ErrorKind::AlreadyExists => source = e.path,
                Err(e) => return Err(format!("Could not save output: {e}")),
            }
        }
        Err("Too many files with the same name.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_replaces_an_existing_export_or_publishes_foreign_files() {
        let dir = tempfile::tempdir().unwrap();
        let original = dir.path().join("clip.mp4");
        fs::write(&original, "first").unwrap();
        let job = Output::new(dir.path()).unwrap();
        assert!(job.publish(&original).is_err());
        let file = job.dir().join("clip.mp4");
        fs::write(&file, "").unwrap();
        assert!(job.publish(&file).is_err());
        fs::write(&file, "next").unwrap();
        let saved = job.publish(&file).unwrap();
        assert_eq!(saved, dir.path().join("clip (2).mp4"));
        assert_eq!(fs::read_to_string(saved).unwrap(), "next");
        assert_eq!(fs::read_to_string(original).unwrap(), "first");
    }

    #[test]
    fn discards_unfinished_outputs() {
        let dir = tempfile::tempdir().unwrap();
        let job = Output::new(dir.path()).unwrap();
        fs::write(job.dir().join("video.part"), "partial").unwrap();
        drop(job);
        assert_eq!(dir.path().read_dir().unwrap().count(), 0);
    }
}
