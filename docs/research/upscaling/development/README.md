# How the integer depth check evolved

The [measurement guide](../../../upscaling.md) describes the current test. These notes explain the choices behind the [final comparison](../comparison/README.md). The early trials reused recordings and played a role in tuning. Their scores should stay separate from the final counts.

## Why a fixed number of exceptions failed

For exact padding, widening signed 16-bit integers by eight bits leaves multiples of 256. The existing detector also recognized a varied grid when **every** residual was within ±16 destination units. The supplied Audacity export peaked at 10. Several SoX noise profiles exceeded 16 even though the source precision was known.

Allowing four exceptions per channel recovered 4 of 16 three-second F-weighted excerpts. It recovered none of the 16 twelve-second excerpts and none of five full tracks. The same kind of export became harder to recognize simply because the track was longer.

## What prototype B recovered

B scaled the allowance with the amount of varied audio and required strongly alternating residuals. The sparse limit of one exception per 10,000 samples left room above roughly 30 per million in the reference F-weighted trials. In the first full-track comparison B recovered 72 of 88 conversions, up from 46. Two of the gains were Low Shibata exports. On Black Sabbath’s _End of the Beginning_ and Opeth’s _In Mist She Was Standing_, just two left-channel samples per track reached 17 units. The longer track lasts about 14 minutes and 10 seconds.

## Why the final check looks locally

On F-weighted material, B accepted two deliberately added 3 kHz pulses of different widths and two 64-sample endings replaced by a quiet sine wave. Each addition affected too little of the track to move the global statistics appreciably. A weighted mean over four consecutive residuals rejects these edits, including edits across a window boundary. A separate local power check catches sustained high tones that cancel in the mean.

The stronger Shibata profile needed a second range for the rate of excursions. We measured its residuals on known exports, then paired each of nine 48 kHz recordings with a deliberately reduced copy. Both received the same type of dither with independent noise. Only the reduced copies triggered the revised detector. The extension applies to a 16-bit grid inside 24-bit PCM. The original narrow rule still accepts some extremely quiet additions.

## Regression material

The [fixture recipe](../../../../core/tests/fixtures/upscaling/README.md) generates noise from digital zero using SoX. Tests superimpose it on known integer grids and deliberately violate the assumptions with extra content. No musical audio is included. Run `cargo test -p flaccompagnon-core --test upscaling` and `cargo test -p flaccompagnon-core --lib bitdepth` from the repository root.

A separate [silent PCM trial](../comparison/silence.tsv) used one second of stereo zero at three widths. Silence has no measurable effective depth. A single nonzero sample in either channel rules it out.
