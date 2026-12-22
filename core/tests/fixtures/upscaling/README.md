# Shaped export noise

The two signed-byte files contain only quantization noise generated from stereo digital zero. Each byte represents one left-channel residual in units of the 24-bit least significant bit. The tests add it to independently widened integer samples. The second half of the stream includes both sparse F-weighted excursions and the denser Shibata case.

Run this Python script in the fixture directory with SoX installed to regenerate the files. The repeatable random stream may differ between builds. Tests use the stored measurements and require no external tool.

```python
from pathlib import Path
from subprocess import check_output

for mode in ("f-weighted", "shibata"):
    pcm = check_output([
        "sox", "-R", "-D", "-t", "raw", "-r", "44100", "-c", "2",
        "-e", "signed-integer", "-b", "32", "-L", "-",
        "-t", "raw", "-b", "24", "-L", "-", "dither", "-f", mode,
    ], input=bytes(8 * 131072))
    left = [int.from_bytes(pcm[i:i+3], "little", signed=True)
            for i in range(6 * 65536, len(pcm), 6)]
    assert len(left) == 65536 and max(map(abs, left)) < 128
    Path(mode + ".i8").write_bytes(bytes(sample & 255 for sample in left))
```
