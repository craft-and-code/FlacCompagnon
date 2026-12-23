# Transcoding reference

`ffmpeg-pink-noise-96.aac` holds two seconds of synthetic mono pink noise, encoded to AAC-LC at 96 kbps by FFmpeg 9.1. FFmpeg's encoder uses Kaiser-Bessel-derived windows, so the file checks that the transcoding search covers them. The regression test uses the checked-in bytes and needs no external encoder.

```sh
ffmpeg -f lavfi -i "anoisesrc=color=pink:amplitude=0.4:sample_rate=44100:seed=11" \
  -t 2 -ac 1 -c:a aac -b:a 96k -flags +bitexact -fflags +bitexact ffmpeg-pink-noise-96.aac
```
