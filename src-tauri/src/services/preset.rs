use super::media::sanitize_stem;
use serde::Deserialize;
use std::path::Path;

#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Mp4,
    Webm,
}

#[derive(Clone, Copy, Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Light,
    Balanced,
    Strong,
}

#[derive(Clone, Copy, Deserialize, Debug)]
pub struct Preset {
    pub format: Format,
    pub level: Level,
}

impl Preset {
    pub fn filename(&self, input: &Path) -> String {
        let stem = sanitize_stem(&input.file_stem().unwrap_or_default().to_string_lossy());
        let ext = match self.format {
            Format::Mp4 => "mp4",
            Format::Webm => "webm",
        };
        let level = match self.level {
            Level::Light => "light",
            Level::Balanced => "balanced",
            Level::Strong => "strong",
        };
        format!("{stem}-{level}.{ext}")
    }

    pub fn encoder_args(&self) -> Vec<&'static str> {
        let (avc, vp9, audio) = match self.level {
            Level::Light => ("20", "24", "192k"),
            Level::Balanced => ("28", "33", "128k"),
            Level::Strong => ("34", "42", "96k"),
        };
        let mut args = vec![
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-pix_fmt",
            "yuv420p",
            "-b:a",
            audio,
        ];
        match self.format {
            Format::Mp4 => args.extend([
                "-c:v",
                "libx264",
                "-crf",
                avc,
                "-preset",
                "medium",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
            ]),
            Format::Webm => args.extend([
                "-c:v",
                "libvpx-vp9",
                "-crf",
                vp9,
                "-b:v",
                "0",
                "-row-mt",
                "1",
                "-cpu-used",
                "4",
                "-c:a",
                "libopus",
            ]),
        }
        args
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conversion_presets_pair_containers_and_codecs() {
        for (format, ext, encoder, codec) in [
            (Format::Mp4, "mp4", "libx264", "aac"),
            (Format::Webm, "webm", "libvpx-vp9", "libopus"),
        ] {
            let mut last = 0;
            for level in [Level::Light, Level::Balanced, Level::Strong] {
                let preset = Preset { format, level };
                let args = preset.encoder_args();
                assert!(preset.filename(Path::new("movie.mov")).ends_with(ext));
                assert!(args.contains(&encoder) && args.contains(&codec));
                let crf = args[args.iter().position(|a| *a == "-crf").unwrap() + 1]
                    .parse::<u8>()
                    .unwrap();
                assert!(crf > last);
                last = crf;
            }
        }
    }
}

#[cfg(test)]
mod integration {
    use super::*;
    use std::process::Command;

    #[test]
    #[ignore = "requires ffmpeg with libx264, libvpx, libopus, and ffprobe"]
    fn encode_and_inspect_all_presets() {
        let dir = tempfile::tempdir().unwrap();
        for format in [Format::Mp4, Format::Webm] {
            for level in [Level::Light, Level::Balanced, Level::Strong] {
                let preset = Preset { format, level };
                let dest = dir.path().join(preset.filename(Path::new("sample.mov")));
                let result = Command::new("ffmpeg")
                    .args([
                        "-v",
                        "error",
                        "-nostdin",
                        "-f",
                        "lavfi",
                        "-i",
                        "testsrc2=size=320x240:rate=24:duration=1[out0];sine=duration=1[out1]",
                    ])
                    .args(preset.encoder_args())
                    .arg(&dest)
                    .status()
                    .unwrap();
                assert!(result.success());
                let result = Command::new("ffprobe")
                    .args([
                        "-v",
                        "error",
                        "-show_entries",
                        "stream=codec_name",
                        "-of",
                        "csv=p=0",
                    ])
                    .arg(&dest)
                    .output()
                    .unwrap();
                assert!(result.status.success());
                let codecs = String::from_utf8(result.stdout).unwrap();
                let expected = match format {
                    Format::Mp4 => ["h264", "aac"],
                    Format::Webm => ["vp9", "opus"],
                };
                assert_eq!(codecs.lines().collect::<Vec<_>>(), expected);
            }
        }
    }
}
