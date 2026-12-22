#!/usr/bin/env bash
# Builds a corpus of audio files with a known history (genuine, upscaled,
# upsampled, transcoded, fake-bitrate lossy, missing or wrong FLAC MD5) for
# manual checks of the app and for calibrating detectors.
#
# The audio is synthetic (pink noise, tones and a sweep from FFmpeg's lavfi),
# so the corpus carries no third-party recording and may be shared freely.
# Every file's history is listed in MANIFEST.tsv next to it; that manifest,
# not the app's current output, is the ground truth.
#
# Usage: tools/test-corpus/make.sh [output-dir]   (default: test-corpus/)
# Needs: ffmpeg (libmp3lame, aac, libopus, wavpack, alac), lame, flac, python3.
# Optional: lossyWAV and the WavPack command-line tools, for two of the traps;
# each is skipped with a message when its tool is missing.
set -euo pipefail

out="${1:-test-corpus}"
seconds="${CORPUS_SECONDS:-12}"
mkdir -p "$out"/{genuine,upscaled,upsampled,transcoded,lossy,integrity,formats,traps}
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
manifest="$out/MANIFEST.tsv"
printf 'file\thistory\texpected\n' >"$manifest"

note() { printf '%s\t%s\t%s\n' "${1#"$out"/}" "$2" "$3" >>"$manifest"; }
# Output options go before the last argument (the output file); bitexact and no
# metadata keep the WAV intermediates free of LIST chunks flac would warn about.
ff() { ffmpeg -hide_banner -loglevel error -y "${@:1:$#-1}" -flags +bitexact -fflags +bitexact -map_metadata -1 "${!#}"; }

# Full-band "music-like" source: pink noise with a slow level envelope, two
# tones and a 20 Hz–20 kHz sweep, so a codec lowpass shows as a clear cutoff.
source_at() { # rate bits out
  local rate="$1" bits="$2" dest="$3"
  ff -f lavfi -i "anoisesrc=color=pink:amplitude=0.35:sample_rate=$rate:duration=$seconds" \
    -f lavfi -i "sine=frequency=440:sample_rate=$rate:duration=$seconds" \
    -f lavfi -i "sine=frequency=3150:sample_rate=$rate:duration=$seconds" \
    -f lavfi -i "aevalsrc='0.08*sin(2*PI*(20*t+((min(20000,$rate/2.2)-20)/(2*$seconds))*t*t))':s=$rate:d=$seconds" \
    -filter_complex "[0][1][2][3]amix=inputs=4:normalize=0,volume='0.6+0.3*sin(2*PI*t/5)':eval=frame,pan=stereo|c0=c0|c1=0.9*c0[a]" \
    -map "[a]" -c:a "pcm_s${bits}le" "$dest"
}

source_at 44100 16 "$work/cd.wav"
source_at 96000 24 "$work/hires.wav"

# Genuine sources.
flac -s -f -o "$out/genuine/cd-16-44k.flac" "$work/cd.wav"
note "$out/genuine/cd-16-44k.flac" "synthetic 16-bit/44.1 kHz" "OK"
flac -s -f -o "$out/genuine/hires-24-96k.flac" "$work/hires.wav"
note "$out/genuine/hires-24-96k.flac" "synthetic 24-bit/96 kHz" "OK (Hi-Res); transcoding not tested above 48 kHz"

# Bit depth padded from 16 to 24 bits.
ff -i "$work/cd.wav" -c:a pcm_s24le "$work/up24.wav"
flac -s -f -o "$out/upscaled/16-in-24.flac" "$work/up24.wav"
note "$out/upscaled/16-in-24.flac" "16-bit padded to 24-bit" "Upscaled"

# CD rate resampled to 96 kHz.
ff -i "$work/cd.wav" -af aresample=96000:filter_size=64:cutoff=0.97 -c:a pcm_s24le "$work/up96.wav"
flac -s -f -o "$out/upsampled/44k-to-96k.flac" "$work/up96.wav"
note "$out/upsampled/44k-to-96k.flac" "44.1 kHz resampled to 96 kHz" "Upsampled"

# Lossy sources decoded back into FLAC ("fake lossless").
for kbps in 128 192 256 320; do
  lame --silent -b "$kbps" --cbr "$work/cd.wav" "$work/mp3-$kbps.mp3"
  ff -i "$work/mp3-$kbps.mp3" -c:a pcm_s16le "$work/mp3-$kbps.wav"
  flac -s -f -o "$out/transcoded/mp3-cbr$kbps.flac" "$work/mp3-$kbps.wav"
  note "$out/transcoded/mp3-cbr$kbps.flac" "LAME CBR $kbps kbps -> FLAC" "Transcoded (MP3)"
done
for preset in 0 2 5; do
  lame --silent -V "$preset" "$work/cd.wav" "$work/mp3-v$preset.mp3"
  ff -i "$work/mp3-v$preset.mp3" -c:a pcm_s16le "$work/mp3-v$preset.wav"
  flac -s -f -o "$out/transcoded/mp3-v$preset.flac" "$work/mp3-v$preset.wav"
  note "$out/transcoded/mp3-v$preset.flac" "LAME VBR V$preset -> FLAC" "Transcoded (MP3)"
done
for kbps in 128 256; do
  ff -i "$work/cd.wav" -c:a aac -b:a "${kbps}k" "$work/aac-$kbps.m4a"
  ff -i "$work/aac-$kbps.m4a" -c:a pcm_s16le "$work/aac-$kbps.wav"
  flac -s -f -o "$out/transcoded/aac-ffmpeg$kbps.flac" "$work/aac-$kbps.wav"
  note "$out/transcoded/aac-ffmpeg$kbps.flac" "FFmpeg AAC $kbps kbps -> FLAC" "Transcoded (AAC)"
done
if ffmpeg -hide_banner -encoders 2>/dev/null | grep ' aac_at ' >/dev/null; then
  # FFmpeg can list AudioToolbox even when the OS won't start the encoder.
  if ff -i "$work/cd.wav" -c:a aac_at -b:a 256k "$work/aacat.m4a" 2>/dev/null &&
    ff -i "$work/aacat.m4a" -c:a pcm_s16le "$work/aacat.wav" &&
    flac -s -f -o "$work/aacat.flac" "$work/aacat.wav"; then
    mv -f "$work/aacat.flac" "$out/transcoded/aac-apple256.flac"
    note "$out/transcoded/aac-apple256.flac" "Apple AAC 256 kbps -> FLAC" "Transcoded (AAC)"
  else
    printf '%s\n' 'Skipping optional Apple AAC sample: could not prepare it.' >&2
  fi
fi
ff -i "$work/cd.wav" -c:a libopus -b:a 128k "$work/opus.opus"
ff -i "$work/opus.opus" -ar 44100 -c:a pcm_s16le "$work/opus.wav"
flac -s -f -o "$out/transcoded/opus128.flac" "$work/opus.wav"
note "$out/transcoded/opus128.flac" "Opus 128 kbps -> FLAC" "Not detectable by the MP3/AAC lattice: Not tested / OK"

# Lossy files whose declared bitrate is higher than their real source.
lame --silent -b 320 --cbr "$work/cd.wav" "$out/lossy/genuine-320.mp3"
note "$out/lossy/genuine-320.mp3" "LAME CBR 320 from PCM" "Lossy, no hint"
for src in 128 192; do
  lame --silent -b 320 --cbr "$work/mp3-$src.wav" "$out/lossy/fake320-from-$src.mp3"
  note "$out/lossy/fake320-from-$src.mp3" "LAME 320 re-encoded from LAME $src" "Lossy, bandwidth points to ~$src"
done
ff -i "$work/aac-128.wav" -c:a aac -b:a 256k "$out/lossy/fake256-aac-from-128.m4a"
note "$out/lossy/fake256-aac-from-128.m4a" "AAC 256 re-encoded from AAC 128" "Lossy, bandwidth points lower"

# FLAC integrity cases.
cp "$out/genuine/cd-16-44k.flac" "$out/integrity/no-md5.flac"
cp "$out/genuine/cd-16-44k.flac" "$out/integrity/wrong-md5.flac"
python3 -I - "$out/integrity/no-md5.flac" "$out/integrity/wrong-md5.flac" <<'PY'
import sys
# STREAMINFO is the first metadata block: 4-byte "fLaC", 4-byte block header,
# then 18 bytes of stream parameters before the 16-byte MD5.
OFFSET = 4 + 4 + 18
for path, fill in ((sys.argv[1], b"\0" * 16), (sys.argv[2], bytes(range(1, 17)))):
    with open(path, "r+b") as f:
        if f.read(4) != b"fLaC":
            sys.exit(f"{path}: not a FLAC file")
        f.seek(OFFSET)
        f.write(fill)
PY
note "$out/integrity/no-md5.flac" "STREAMINFO MD5 zeroed" "No MD5 signature"
note "$out/integrity/wrong-md5.flac" "STREAMINFO MD5 replaced" "MD5 mismatch"
head -c $(($(wc -c <"$out/genuine/cd-16-44k.flac") * 2 / 3)) "$out/genuine/cd-16-44k.flac" >"$out/integrity/truncated.flac"
note "$out/integrity/truncated.flac" "last third cut off" "Damaged / decode error"
cp "$work/cd.wav" "$out/integrity/wav-named.flac"
note "$out/integrity/wav-named.flac" "WAV with a .flac extension" "Extension mismatch"

# Other containers carrying the same genuine audio.
ff -i "$work/cd.wav" -c:a alac "$out/formats/alac.m4a"
note "$out/formats/alac.m4a" "ALAC 16/44.1" "OK"
ff -i "$work/cd.wav" -c:a wavpack "$out/formats/wavpack.wv"
note "$out/formats/wavpack.wv" "WavPack lossless" "OK (verdict partly unavailable)"
cp "$work/cd.wav" "$out/formats/pcm.wav"
note "$out/formats/pcm.wav" "WAV 16/44.1" "OK"
ff -i "$work/cd.wav" -c:a pcm_s16be "$out/formats/pcm.aiff"
note "$out/formats/pcm.aiff" "AIFF 16/44.1" "OK"

# Known traps: histories that commonly fool spectral detectors, in either
# direction. "expected" is the true history; a detector may legitimately
# miss the hard ones, and the point is to see how it fails.
# A lossy source run through a mastering-style chain (shelf EQ, compression,
# limiting, 24-bit output), like DJ "audio enhancers" such as Platinum
# Notes. These effects change the treble relative to the original codec
# cutoff, which can make it harder to recognize.
ff -i "$work/mp3-128.wav" \
  -af "highshelf=f=9000:g=4,equalizer=f=60:t=q:w=1:g=2,acompressor=threshold=-18dB:ratio=3:attack=10:release=120:makeup=3,alimiter=limit=0.89" \
  -c:a pcm_s24le "$work/enhanced.wav"
flac -s -f -o "$out/traps/enhanced-from-mp3-128.flac" "$work/enhanced.wav"
note "$out/traps/enhanced-from-mp3-128.flac" "LAME CBR 128 -> EQ, compression, limiting, 24-bit (Platinum-Notes-like chain)" "Transcoded (MP3), hard: processing may mask the cutoff"

# 256 kbps re-encoded at 320: the source lowpass sits close to 320's own, so
# the bandwidth alone barely separates them.
lame --silent -b 256 --cbr "$work/cd.wav" "$work/mp3-256b.mp3"
ff -i "$work/mp3-256b.mp3" -c:a pcm_s16le "$work/mp3-256b.wav"
lame --silent -b 320 --cbr "$work/mp3-256b.wav" "$out/traps/fake320-from-256.mp3"
note "$out/traps/fake320-from-256.mp3" "LAME 320 re-encoded from LAME 256" "Lossy, hard: cutoff close to a genuine 320"

# A high-bitrate MP3 without a lowpass, the trait that makes Fraunhofer-style
# 320 kbps files hard to tell from lossless. LAME with its lowpass disabled
# stands in, since no Fraunhofer encoder is freely available.
lame --silent -b 320 --cbr --lowpass -1 "$work/cd.wav" "$work/mp3-fullband.mp3"
ff -i "$work/mp3-fullband.mp3" -c:a pcm_s16le "$work/mp3-fullband.wav"
flac -s -f -o "$out/traps/mp3-320-fullband.flac" "$work/mp3-fullband.wav"
note "$out/traps/mp3-320-fullband.flac" "LAME CBR 320 with no lowpass (Fraunhofer-like full band) -> FLAC" "Transcoded (MP3), hard: no cutoff to find"

# The opposite trap: a genuine but dark analog master. A gentle two-stage
# rolloff (not a brickwall) and a tape-like hiss floor that reaches Nyquist.
# It must not be reported as a transcode.
ff -i "$work/cd.wav" -f lavfi -i "anoisesrc=color=white:amplitude=0.0015:sample_rate=44100:duration=$seconds" \
  -filter_complex "[0]lowpass=f=7000:p=1,lowpass=f=11000:p=1[d];[1]pan=stereo|c0=c0|c1=c0[h];[d][h]amix=inputs=2:normalize=0[a]" \
  -map "[a]" -c:a pcm_s16le "$work/dark.wav"
flac -s -f -o "$out/traps/dark-analog-master.flac" "$work/dark.wav"
note "$out/traps/dark-analog-master.flac" "genuine 16/44.1, gentle analog-style rolloff plus hiss" "OK (must not be flagged)"

# lossyWAV ("lossyFLAC"): removes bits below the noise floor block by block,
# keeps the full band, then FLAC packs the zeroed bits. Optional tool.
lossywav_bin="$(command -v lossyWAV || command -v lossywav || true)"
if [ -n "$lossywav_bin" ]; then
  (cd "$work" && "$lossywav_bin" cd.wav --quality standard --quiet >/dev/null)
  # Match lossyWAV's 512-sample processing blocks at this fixture's 44.1 kHz.
  flac -s -f -b 512 -o "$out/traps/lossywav-standard.flac" "$work/cd.lossy.wav"
  note "$out/traps/lossywav-standard.flac" "lossyWAV --quality standard -> FLAC" "Lossy (lossyWAV), hard: full band kept"
else
  printf '%s\n' 'Skipping lossyWAV sample: tool not found.' >&2
fi

# WavPack hybrid: the lossy .wv alone, without its .wvc correction file, and
# the same lossy audio decoded into FLAC. Optional tools.
if command -v wavpack >/dev/null && command -v wvunpack >/dev/null; then
  wavpack -q -y -b320 "$work/cd.wav" -o "$out/traps/wavpack-hybrid-320.wv"
  note "$out/traps/wavpack-hybrid-320.wv" "WavPack hybrid 320 kbps, no correction file" "Lossy (WavPack hybrid)"
  wvunpack -q -y "$out/traps/wavpack-hybrid-320.wv" -o "$work/wvhybrid.wav"
  flac -s -f -o "$out/traps/wavpack-hybrid-320.flac" "$work/wvhybrid.wav"
  note "$out/traps/wavpack-hybrid-320.flac" "WavPack hybrid 320 kbps decoded -> FLAC" "Lossy source, hard: full band kept"
else
  printf '%s\n' 'Skipping WavPack hybrid samples: tools not found.' >&2
fi

echo "Wrote $(($(wc -l <"$manifest") - 1)) files to $out (see $manifest)"
