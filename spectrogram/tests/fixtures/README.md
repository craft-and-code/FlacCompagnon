# Legacy intensity palette reference

`legacy-intensity.png` was generated from silence using the filter from FlacCompagnon before commit `f47e272`, without reading or copying FFmpeg implementation code:

```sh
ffmpeg -f lavfi -i 'anullsrc=r=48000:cl=mono,atrim=duration=1' -lavfi 'showspectrumpic=s=512x512:mode=combined:legend=1:color=intensity:scale=log:gain=3' -frames:v 1 legacy-intensity.png
```

The RGB legend is sampled at x=678, y=64..575 (loud to quiet). Thirty-three measured stops retain the historical hues within eight RGB code values across that legend. This is visual palette compatibility: FFT, channel aggregation, gain, dB bounds and geometry remain the Rust engine's, so old/new image pixels and displayed levels are not interchangeable.
