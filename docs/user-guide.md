# User guide

FlacCompagnon brings library analysis, listening, tag editing and conversion together. This guide follows a simple flow: drop some tracks, browse the results, then change only what you choose to change.

## First launch on macOS

Open the DMG and drag **FlacCompagnon.app** to **Applications**. If macOS says it cannot verify the app on first launch, dismiss the alert and go to **System Settings → Privacy & Security**. Under **Security**, choose **Open Anyway** when macOS offers it. [Apple's instructions](https://support.apple.com/en-us/102445)

## Help inside the app

The **Help** menu opens a window with five topics: getting started, how to review results, what every table column measures, the inspector and spectrogram settings, and the keyboard shortcuts. Each menu item opens its own topic; the list on the left switches between them.

The **Tools** menu holds **Settings…** (⌘, on macOS, Ctrl+, elsewhere), **Compare Two Selected Files…** (see below) and the two commands that change something outside the list: **Add Missing MD5 Signatures…** and **Check for Updates…** (see below).

Changes in **Settings** apply immediately and are remembered. **Analysis** chooses the checks for the next scan. Use **Authenticity and integrity only** for a quick first pass. The **Checks** column and the advanced analysis report identify skipped checks and checks that gave no result. To complete a report, select the extra checks and add the same files again. Unchanged files are analyzed with the combined selection and the app refreshes the existing rows.

**Spectrograms** controls the color palette, PNG size, inspector quality and when the preview loads. **General** controls what the Dock icon does when a scan finishes in the background and whether the app checks for updates at startup.

On macOS, a small bar inside the Dock icon follows the analysis window once progress is above 0%. When a scan finishes in the background, the icon bounces once and shows the number of newly imported files. The badge clears when you return to the window. Either alert can be turned off in **General**. **General** can also send a system notification with the number of files to review. Notification delivery depends on your system settings. A failed scan leaves a red bar until you come back. A cancelled scan or one that ends while the window is in front shows nothing.

The **Help** menu opens a window with five topics: getting started, what each verdict means, what every table column measures, the inspector and spectrogram settings, and the keyboard shortcuts. Each menu item opens its own topic; the list on the left switches between them.

## Before you start

You can drop one audio file or a whole folder. Subfolders are scanned, and files already in the list are not added twice. Generated spectrogram subfolders are skipped within the folder you choose. If it contains no supported audio, the app says so.

Analysis never changes your files. Writing to disk always requires a clear action: saving tags or artwork, renaming or renumbering a track, converting, generating spectrograms or saving a report.

**APE** (`.ape`) and **lossless WavPack** (`.wv`) with integer samples get the same **Real bits**, **Upscaled**, **Upsampled** and **Transcoded** checks as FLAC. The upsampling check runs above 48 kHz. The MP3/AAC signature search runs at 32, 44.1 and 48 kHz when the track is long enough. A missing signature score at 96 kHz still allows a depth and upsampling verdict.

For floating-point APE or WavPack, hybrid WavPack base streams and Musepack (`.mpc`, `.mp+`, `.mpp`), you can inspect the decoded signal and spectrogram. These profiles lack the original integer evidence required for the depth and full authenticity checks. The **Checks** column and inspector explain when these checks are unavailable for the decoded profile. FlacCompagnon reads the `.wv` alone. File MD5 and CRC32 identify the stored bytes. Only FLAC files have a FLAC audio MD5 check.

**AAC playback and analysis.** Some AAC files in M4A containers have timing information that the decoder cannot interpret unambiguously. This includes some files exported by FFmpeg and Apple encoders. A decoding error means the signal could not be analyzed. The **Transcoded** check on lossless files looks for AAC or MP3 traces in already decoded audio and works independently of direct M4A support.

## Analyze files by drag and drop

1. Open FlacCompagnon.
2. Drop a folder or audio files on the large central area, or click it to open the native audio picker.
3. The list shows the files and their findings, including the integrated LUFS for each track, when the analysis finishes. If the import fails, the reason stays visible and earlier results stay in the list.

The **Speed** tile shows the current thread limit. Processing files and searching for AAC/MP3 signatures share this limit. The limit matches the number of available logical CPUs. Playback lowers it by one to leave more CPU time for audio, with at least one thread for analysis. Pausing or stopping restores it. Work already in progress adjusts between files and search passes.

While the files are analyzed, the window shows what is happening instead of a bare bar: the folder, the time left and when the batch should finish (estimated from the data read so far, after about 10 seconds), the files done, the speed, the elapsed time and the playing time already checked. **Stages** lists the folder scan, any unchanged files reused from earlier results, and each file a worker is on with its current step: reading and fingerprinting, opening, decoding and measuring, or the transcoding search. **To review** lists the latest files with findings as they finish. **Incomplete checks** counts files by check when a result is missing. **Live log** has one line per finished file with its format, duration of analysis and findings; **Copy log** puts the whole log on the clipboard. The usual table replaces this screen when the analysis ends.

**Add titles…** opens the same picker. On macOS, you can select several files and folders together. On Windows and Linux, the picker selects files and **File → Analyze Folders…** selects folders. Drag and drop works on all three platforms.

To look at one file's spectrogram without analyzing it, drop an audio file on **Preview one file** on the start screen or click the block to choose it. **Spectrograms → Open File Spectrogram…** also works when the table already has results. After you choose a file, its whole-track spectrogram appears in Fast mode while the file is decoded. No check runs, there is no verdict, and the file is not added to the list. Switch between the **Mix**, **L** and **R** channels and a **Linear** or **Log** frequency scale. The viewer checks that the file still matches before showing a cached channel. Click the selected channel again to retry a failed plot. A kHz scale runs down the right side, and dashed **Lines** at 16, 20 and 22 kHz mark where a lossy encoder usually cuts (MP3 or AAC around 128 kbps, MP3 around 256–320 kbps, and the full CD band); they are landmarks, not a verdict, and the **Lines** switch hides them. **Open another file…** replaces it; **Analyze this file** closes the window and analyzes the file with the checks chosen in Settings. This button is available from the start screen or the analysis results.

Select **Cancel** to stop a scan, even while the app is listing files. Any tracks that finished analysis are kept. Add the same folder again to analyze remaining, new or modified tracks. FlacCompagnon reuses results when the file size and full modification timestamp match. An older report that stores only whole seconds stays readable and its tracks are analyzed again when added. To force a fresh analysis, remove the track’s row before adding it again. If a file changes while it is being scanned, its row reports the change. Add the file again after the edit has finished.

Each row represents one track. Visible columns can show the format, sample rate, bit depth, a detection and level measurements. A result calls attention to a measured property; it does not replace listening. **Folder** and **Path** show where each track lives, which helps when the list gathers several folders; hover either one for the full folder. To move a column, hold its header for a moment and drag it left or right; right-click the header row to show or hide columns.

**Format** shows the container found when reading the file. The inspector labels it **Container**. A mismatch with the filename extension is flagged. **Codec** identifies the encoded audio when the container can hold several codecs. **Bits** is the declared integer precision and **Real bits** is measured. **Rate** is the sample rate, **Ch** is the channel count, and **Bitrate** is the audio-only average when the audio payload size is available, or the whole-file average otherwise. **Quality** describes the detected format and available authenticity evidence. [Analysis index](index.md#authenticity)

Drag a row by its handle (the dots at the start of the row) to change the order of the list. Keep dragging past the edge of the window to hand the files to another app instead: drop them on a Finder window, a tag editor or any app that accepts files. File copying also works while a column sort is active. When the row is part of a selection, the whole selection goes. Switching away before releasing the row cancels the drag. The files are always copied, never moved, and files missing from disk are left out.

New lists start grouped by album folder, with the stacked icon beside **File**. Click **File** to cycle through all filenames from A to Z, all filenames from Z to A, and album order. Numbered folders such as `CD 1` and `Disc 2` stay in the same album in disc order. Right-click a header and choose **Manual order** to return to the manual list. Reopened reports keep their saved order.

**Upscaled** can also appear on a 24-bit export with shaped dither. **≈16-bit** under **Real bits** means the samples cluster around a 16-bit grid even though the file may use all 24 bits. Keep the original file. Quiet content can resemble export noise and the estimate alone cannot establish that reducing the depth is lossless.

**Digital silence** appears when every decoded sample on all channels is zero throughout the track. **Bits** keeps the declared depth and **Real bits** shows a dash. Click the badge to filter these tracks. A silent intro or a single silent channel still allows the rest of the track to establish the [effective depth](upscaling.md). On a completely silent track, the AAC/MP3 search is skipped and the lattice score is left empty.

Older reports remain readable. Run a bit-depth or authenticity scan on the audio files to refresh older 24-bit results. The [comparison with Lossless Audio Checker](upscaling.md#validation-study) describes the trials and limits.

Opening a saved report shows the original measurements. Scan the audio again with **Spectral cutoff** or **Authenticity** to refresh affected measurements. Reuse depends on the calculation version, whether the report contains a measured rolloff, and whether the other requested checks are current.

**Possible upsampling** indicates a persistent drop in bandwidth. Above 48 kHz, [the detector](upsampling.md) can compare both the shape of the drop and the noise floor above it across channels. Each active channel must confirm it in at least 70% of its own windows. A sharp filter in the original recording can produce the same finding.

Click a badge in **Detections** or above the table to show only tracks with that finding. The funnel also lists each badge and the broader filters **To review**, **Checks without results** and **Missing files**. When several filters are checked, a track can match any of them. The number on the funnel counts the active filters. **Clear filters** resets those choices and keeps the search text. Hover **Checks** for details. **MD5** shows **✓ OK** when the FLAC signature matches. Enable the optional **Signal** column to open the inspector on reported clipping, clicks or dropouts.

**Bitrate** and **Est. bitrate** are hidden by default. Enable either from the table header menu. The app remembers your choices across launches. In **Full analysis results → Source & integrity**, **Est. bitrate** appears directly below **Bitrate**. Matching values mean the spectral cutoff gave no indication of a lower bitrate. `320 kbps` next to `⚠ 128 kbps` means the file was probably a 128 kbps track saved again as 320; a FLAC made from an MP3 shows `⚠` the same way. A lower number without ⚠ on a lossless file is a sharp treble cut that no codec trace confirms. A greyed number was not tested (Opus, mono, DSD) and repeats the bitrate. Hover the cell for the reason, and click either header to sort. Encoders choose their own treble limit, so a lower number is a reason to listen, not proof; see [Estimated bitrate](spectral-cutoff.md#estimated-bitrate).

**Float** under **Bits** is normal for MP3, AAC, Ogg and Opus. These files store a description of the sound instead of samples, so they have no bit depth to declare, and **Real bits** shows a dash. It says nothing about quality. **Help → Columns and Measurements** explains this and the other terms, such as dBFS, LUFS and correlation, in plain language.

> **On-screen cue:** use the small magnifier on a row to reveal the file in Finder or Explorer. The nearby play button starts that track.

Right-click a row for **Inspect**, **Play**, **Show in Finder** / **Show in File Explorer** / **Show in Folder**, **Copy Paths**, **Rename…** and **Remove from List**. **Play** changes to **Stop** on the active track. Use Shift+Cmd+R and Option+Cmd+C on macOS, or Ctrl+Shift+R and Ctrl+Alt+C on Windows and Linux. When the row is part of a selection, these actions act on the selected files. The file browser opens up to five folders, and the paths are copied one per line in table order. Remove from List never deletes files.

To rename a track, select its row by itself. The text cursor over the filename indicates that you can click to edit it. Leave a short pause after the selection click. **Enter** applies the new name while keeping the extension; **Escape** cancels. Renaming never replaces an existing destination. Audio measurements, including album loudness in exports, stay associated with the renamed track. Wait for the rename to finish before adding more files.

The toolbar trash button removes the selected tracks from the list and clears the selection. With nothing selected, it clears the whole list. After removing a selection, another click clears the remaining list. These actions never delete the audio files from disk. FlacCompagnon asks before discarding unsaved tags when you remove selected rows or replace the report.

To understand a column, open its article in [Analyses](index.md). Every article explains what the measurement observes and its limitations.

### Inspect a track

After an album scan, the findings and measurements for the first available track appear above the table. The spectrogram appears as soon as it is ready. Click another row to preview that track. A JSON report shows its results immediately and waits for you to open the inspector before decoding audio.

Click the spectrogram or **Full analysis**, or double-click a row. Two spaced clicks on the filename still start a rename. The arrows in the inspector follow the current sort and filter. **Back to table** or **Escape** returns to the list.

The inspector lists findings and incomplete checks. For PCM, **AAC/MP3 · unsupported rate** means the file is outside the 32, 44.1 and 48 kHz rates covered by the AAC and MP3 signature search. Other applicable checks, including upsampling and bit depth, remain available. DSD has a separate content check. **DSD content** appears when only the header could be verified. [Transcoding detection](transcoding.md)

**Transcoded** indicates a possible lossy source. Either the AAC or MP3 check can trigger it. The MP3 check prefers loud passages without full-scale samples because clipping can hide the signature. For a file with one channel, it also checks whether the MP3 alignment stands out from the other measured positions. Hover over **Transcoded** to see whether MP3, AAC or both were detected. The [AAC confidence indicator](transcoding.md) describes repeatability. An uncertain result keeps the alert. Unverified means this extra check was unavailable. Reanalyze a track to refresh an older report.

While a track opens in **Advanced**, a compact indicator takes the place of the spectrogram. After reading the file, **Counting audio samples** determines the exact length for the time axis. The indicator shows progress and the estimated time left when it knows the total. The step list, speeds and elapsed time appear below the bar. The preview above the table shows the current step on one line. The gallery loads saved images when opened.

Both views show alerts and key measurements. **Advanced** adds the graph and its tools. Expand **Full analysis results** to see measurements even if their columns are hidden. A missing recording leaves its report readable. If the analysis includes a CRC32 checksum, the inspector checks it before drawing. The inspector rechecks the file before reusing a decoded preview or a cached spectrogram, starting or resuming playback, seeking in the audio, or saving a view. When playback starts in the inspector, these checks also apply when you resume or seek from the results footer or use media controls. If the file was replaced, the report stays readable and asks you to analyze the track again.

Above the measurements, the **File quality** card shows the declared resolution, evidence about the source and the quality tag comparison when available. The clipping card gives the margin before the ceiling when measured. The dynamics card describes the loud passages using DR and gives the crest factor for the entire track when available. [Clipping](clipping.md) · [Dynamic range](dynamic-range.md)

You can also open a saved JSON report in Phémios. Its shared summary shows the measurements for the selected track. Expand the results to see which checks were skipped. Aède keeps the original event times, durations and channels.

The summary groups measurements under **Source & spectrum**, **Levels & dynamics** and **Stereo & signal**. **Authenticity → No alerts** means that the available checks found no evidence of bit-depth upscaling, upsampling or transcoding. In **Full analysis results → Source & integrity**, use the copy buttons to copy the complete **File MD5** or **File CRC32** when available. Both cover the file’s bytes. The separate **MD5** row shows the verification status of the FLAC audio signature.

Choose **Spectrogram** or **Waveform**. Click a finding in the **Inspect** panel to see the relevant view. Some findings describe a whole track. Only timed events have a location. Drag on the graph to zoom, then drag the frame in **Overview** to pan. A click on the playback bar moves the native player without changing its play or pause state. In Advanced and in the results footer, drag the playback slider to preview a position and release it to seek there. In both places, the cursor holds the requested position until the native player confirms the seek. In **Advanced**, the timestamp beside the right end of the slider shows the end of the visible passage. When the full track is visible, it shows the track duration. **Loop** follows the timestamp and repeats the passage. Its icon stays blue while active. The channel setting changes the graph. Playback follows the configured output.

In **Advanced → Spectrogram**, **Lines** toggles the 16, 20 and 22 kHz reference lines that fall within the visible frequency range. The app remembers your choice. The guides are drawn only on the live graph.

Open **Settings → FFT size** on the live spectrogram to use **256** or **512** samples for short transients. The readout shows the frequency bin spacing and window duration for the track’s sample rate. Larger sizes give finer frequency detail.

Once zoomed in, drag the left or right edge of the **Overview** frame to change the interval while keeping the opposite edge fixed. For keyboard control, press **Tab** to focus either edge and use the arrow keys. The centre of the frame still pans the view.

**Spectrograms › Inspector Quality** sets the resolution for newly opened tracks. **Normal** (default) uses a 4096-point FFT with 50% overlap. **Fast** uses a 2048-point FFT without overlap for the full track. A remembered zoom follows the current quality. An FFT size chosen explicitly in the inspector or restored from a saved view stays with that view. Both modes draw from left to right during decoding, with a percentage in the table preview and in **Full analysis**. Zooming or changing channels also shows the new columns as they finish. A saved PNG or a verified cached spectrum can appear immediately. Quality settings persist across restarts and leave analysis results unchanged.

**Spectrograms › Color** sets the palette for live previews, the inspector and PNG exports. Changing it updates the live display immediately, including in full screen. A palette chosen in the inspector’s **Settings** applies only to that view. Saved images and restored views keep their original colors.

**Spectrograms › Preview Loading** sets whether selecting a row loads its spectrogram. **Automatically** (default) starts as soon as the selection settles. **On click** leaves the preview empty with a **Load spectrogram** button, which saves decoding while you move through a long list; opening **Full analysis** always loads the track.

**Full screen (F)**, beside the zoom buttons, shows the current spectrogram view with nothing but data: a black background, thin axes in kHz and time with round values, a dB scale and one line of file facts. It keeps the zoom, palette and cutoff line of the view. If a zoom or channel change is still being computed, you can follow the same progress in full screen. Saving becomes available once the plot is complete. Press **F** or **Escape** to return to the inspector.

Use **Marker** or **Area** to add notes. **Clear selection**, beside **Area**, becomes available when you draw an area or drag to zoom. It discards the unsaved area or restores the view from before the drag, even after panning in **Overview**. **Save view** creates a numbered PNG in the adjacent `spectrograms/` folder once the save completes. A saved spectrogram PNG also shows the waveform of the same passage. Use **Saved images** to browse the exported PNGs.

The preview, the inspector and the web reader show the track’s quality and detection badges. A help cursor marks the badges with an explanation you can read by hovering. A green shield before the badges means that the FLAC MD5 matches. A red shield means that it differs or that verification failed. Hover over the shield for the result. A missing or unverified signature shows no shield. A muted quality badge describes the file’s declared specifications. The preview looks for the track’s PNG in `spectrograms/`, then in `spectres/` if the first image is missing or unreadable. It uses the same numbered filename as the export for tracks with the same base name. If several spellings match, it prefers the exact export name when its PNG header is valid. Click **Compute spectrogram** in the top-right corner of a saved preview to display the spectrum calculated from the audio. That preview stays visible for the same audio during and after an album loudness measurement, whether you start it from the table or the inspector. The **Advanced** view opens on the live signal. Open **Saved images** to see thumbnails of saved spectrograms and waveforms, including annotated versions. Click a thumbnail to enlarge it. When more than one image is available, the viewer shows its position and total (for example, 2 / 3). Use the side arrows or the left and right arrow keys to view adjacent images. Browsing the images keeps the graph and its settings in place.

The line below **Waveform** shows the sample peak and RMS level in dBFS, followed by the crest factor in dB. The values follow the visible interval when you zoom or pan.

For the entire track, open **Full analysis results → Levels & dynamics**. **Track RMS** (dBFS) and **Crest factor** (dB) include every channel and silent passage. They stay fixed while you zoom. **Dynamics** uses only the loudest blocks for its RMS. See [how the levels are calculated](dynamic-range.md).

The Advanced inspector labels the detected **Container** above the analysis. Known encodings display a label such as **FLAC · Lossless**. This describes the current encoding. The authenticity checks separately report evidence about the source. **Source Nyquist** gives half the source sample rate, or 48 kHz for a 96 kHz file. The inspector also shows **Global stereo correlation** for two-channel tracks when the phase check is available, and [**Spectral rolloff (85%)**](spectral-cutoff.md#spectral-rolloff-85) when **Spectral cutoff** was measured. Both describe the track across its duration.

Open **Full analysis results → Additional measurements** to see the inferred **MIME type** for recognized containers, such as `audio/flac`. **Mid energy** and **Side energy** are the raw sums of squares in normalized stereo PCM. They are also stored in JSON when measured. [Media type registry](https://www.iana.org/assignments/media-types/media-types.xhtml#audio) · [Mid and Side definitions](stereo-balance.md#full-band-side-mid)

**Samples per channel** counts the frames actually decoded, including the final partial analysis window. A stereo frame has one sample per channel. When analyzing a DSD source, the count describes the decoded PCM used for measurement. **PCM min / max** gives the signed sample range across all channels. **Global Side/Mid** compares lateral and central power on the whole stereo track in dB. Enable **Clipping and true peak** for the range and **Stereo and balance** for the ratio. Reanalyze the audio from older reports to fill these fields. [PCM sample range](clipping.md#pcm-sample-range) · [Full-band Side/Mid](stereo-balance.md#full-band-side-mid)

**Stereo & signal** shows the channel mode and L/R balance. **Mono** and **Multichannel** give the channel layout reported by the decoder. On a two-channel track, **Stereo**, **Dual mono** and **One active channel** describe the analyzed signal. **Dual mono** means the two channels carry nearly identical audio. **2 channels** means the report gives the channel count without a stereo check result. The **Global Side/Mid** value has a descriptive width label when the ratio is suitable. The raw sample amplitude is listed under **Full analysis results → Additional measurements → Raw PCM peak**. [Stereo width guide](stereo-balance.md#full-band-side-mid) · [PCM peak](clipping.md#pcm-sample-range)

**Possible cancellation in mono** means parts of the left and right channels may weaken when mixed together. This appears as an informational note in the analysis summary. In **Inspect**, select the finding to locate its passage when a time is available. If you plan to play the track in mono, audition the mono mix to judge the effect. [Local phase](local-phase.md)

**Noise floor estimate** describes the level of quiet passages, in dBFS. **Cannot estimate** means the check ran with insufficient coverage or level separation. **Not run** or **Not measured** means the report does not contain this check's measurement. Hold the pointer over the value for details. The JSON includes the number of eligible windows and their levels. [Method and JSON example](noise-floor.md)

Right-click a table header to show either optional column. CSV and JSON include both values as `rms_dbfs` and `crest_factor_db`. Each track page in a PDF includes them too. For an older report, analyze the audio again with **Dynamic range** and **Spectral cutoff** enabled. The [cutoff](spectral-cutoff.md) now preserves content even when the channels have opposite polarity.

### Measure album loudness

Choose **Analysis → Measure Album Loudness**. Selecting tracks chooses their albums. With no selection, the command measures every album in the list. Each measurement uses all listed tracks in the album’s folder, including those in numbered disc subfolders. Import every track before measuring an album for use in Phémios.

If an album cannot be measured, the message identifies the track and the reason. For a FLAC MD5 mismatch, check the source file. For a failed analysis, read the error in the table. If you skipped **Loudness**, enable it in **Settings → Analysis** and add the track again.

In **Full analysis results → Additional measurements**, use **Measure album** in the **Album loudness** row to measure the open track's album. The live graph stays in place and the inspector shows the value when the measurement completes. Available album loudness is separate from integrated loudness for the track alone.

The **Album LUFS** column shows the measurement on each track it covers. It shows a dash when a track has no album reading. You can sort or filter by the album value. Removing a track from the list keeps the measurement on its remaining tracks.

You can select tracks and inspect their tags during the measurement. **Cancel album measurement** keeps the albums already measured in this run. Use **Save…** or **File → Export → JSON** to keep the measurement with the report.

### Add a missing FLAC MD5 signature

Some encoders leave the FLAC MD5 signature empty, so the **MD5** column says **No signature** and the file cannot be checked later. Choose **Tools → Add Missing MD5 Signatures…** to write one. Selecting tracks limits the command to them; with no selection it covers every listed FLAC without a signature. A confirmation names the number of files first.

FlacCompagnon re-encodes each unsigned native FLAC losslessly into a temporary file. The result retains the original PCM, tags and artwork. After verifying the new signature, the app replaces the source and updates the **MD5** column. It skips damaged files and reports them in the batch summary. Cancellation or a failed verification preserves the source.

### Compare two tracks

Select exactly two visible tracks. Choose **Compare Two Selected Files…** from the **Tools** menu or right-click either selected track to find the same command. The window identifies the tracks as **A** and **B**, shows their measurements and displays B − A in the last column. A **same** verdict means the two analysis labels match. **Swap A and B** exchanges the tracks.

Use **Compare audio** to check whether the decoded samples match. Both tracks need the same sample rate and channel count. When both multichannel files identify their speakers, the layouts must also match. If matching audio starts up to two seconds apart, the check can skip the extra leading silence and report the time shift. When samples differ, it shows the share of differing samples, the peak sample difference and any extra audio at the end. The check compares decoded samples independently of tags and file format.

### Check for updates

Choose **Tools → Check for Updates…** to ask GitHub for the latest release. The window shows your version, the latest one and its release notes. **Download** saves the installer for your computer in the Downloads folder and checks it against the SHA-256 checksum GitHub publishes for it; a file with a wrong checksum is deleted. You can close the window while the download finishes in the background. If the latest release changed since the check, use **Try Again** to review the current version before downloading. **Open Installer** then opens the disk image on macOS or starts the setup program on Windows; on Linux it shows the downloaded file. Quit FlacCompagnon before installing. Nothing is installed without your action. When no installer fits your computer (an Intel Mac, for example), **Release Page** opens the release in your browser.

Tick **Check when FlacCompagnon starts** in the same window to check once per launch; the window then opens only when a newer version exists. The box is off until you tick it. The check sends GitHub an ordinary web request with the app's name and version, and nothing about your files.

## Open files without analysis

On the start screen, drop files or folders on **Open without analysis**, or click the block to open the native picker. macOS accepts files and folders together. On Windows and Linux, the block opens the file picker, and **File → Open Folder Without Analysis…** opens the folder picker. Use **Add files…** or drop more audio on the table to extend the list.

The table displays the standard tags in the order of the tag panel, followed by extended tags found in the list and the full file paths. Click a tag or **Path** header to cycle through ascending, descending and manual order. Right-click a header to show or hide columns. Hold a header and drag it to move the column.

Select a track and click a tag cell again to edit it in place. You can also tab to a cell and press **Enter**. Leave the field or press **Enter** to prepare the change. **Escape** cancels the current edit, and **Shift+Enter** inserts a line break in a comment. A blank value clears the tag when saved. Columns highlight pending values and offer an undo button to restore the original value. **Save tags** writes all pending changes, including changes on tracks hidden by the current filter.

Selecting one or more tracks opens the left tag panel. Use **Edit selected tags…** to reopen a panel you have hidden. **Apply** prepares the changes for every selected track. Fields you leave untouched keep their individual values. You can review or undo the changes in the table before choosing **Save tags**.

**Search online…** stages tags and artwork from the selected release. Select one track and choose **Spectrogram…** to see it in the same viewer as **Preview one file**. For conversion or compression, choose **Convert files…**, then **Add N selected**. Empty the list to return to the start screen. You can also drop a saved JSON report on the table to reopen it. The app asks before discarding pending tag edits.

## Edit tags and artwork

Select one or more tracks in the list. The **Tags** panel opens on the left. Its close button hides the panel and keeps your selection; a **Tags** button then appears beside the file count above the table to bring it back, and the choice is remembered.

The tag panel starts in **View** each time the app opens. Switch to **Edit** in the panel when you want to make changes. This choice lasts for the current session. **View** only shows the tags, each value on one line: a value longer than the panel slides slowly to its end and back, shows in full in its tooltip and is copied by a click; after the common fields come the encoder and every other tag the files carry (ISRC, ReplayGain, MusicBrainz ids, custom tags), under their raw names, followed by the track’s folder and path. **Edit** opens the editor described below. Unsaved changes keep the panel in Edit. Drag the panel’s right edge to make it wider or narrower (the arrow keys work too once the edge has focus); the width is remembered, and a double click on the edge restores the default.

It contains the album artwork and the common fields: title, artist, album, album artist, year, genre, track number and comment. Edit one or more fields, then use **Save** at the bottom of the panel to write the changes to the selected files.

Artwork follows the role chosen in the list beneath the cover, such as _Front cover_ or _Back cover_. Change the role to display the matching image. You can:

- switch to **Edit**, then drop an image on the cover to stage it for the selected tracks;
- use the export button below the image to extract it to the folder the selected tracks share. Tracks on different drives or network shares need separate selections. When exporting several images, the export uses the picture role selected at the start.
- use the trash button to stage its deletion.

Local, downloaded and embedded artwork is limited to 16 MiB (about 16.78 MB) and 64 megapixels. This byte budget covers the maximum size of a FLAC picture block. Resize an oversized image before adding it. An unavailable embedded preview does not prevent editing the file's text tags or remove its original picture data.

Image headers must provide valid dimensions. Classic TIFF is supported; BigTIFF, TIFF files with SubIFDs and BMP files wrapping JPEG/PNG are refused. This checks image geometry without decoding the complete raster.

Changes remain pending until you select **Save**. **Reset** discards the draft, including a cover image that is still loading. If some files fail to save, FlacCompagnon shows the first error and keeps the edits for a retry.

**Renumber** updates the track number and track total for selected rows visible in the table, in the current sort order. If the results, selection or order change before you confirm, review the table and open **Renumber** again. If a file fails to update, the batch continues and the summary shows the first error.

### Look up tags online

Applying a release stages the album title, album artist, year and front cover when available. It preserves each track’s artist, track total and other picture roles. Select one file and pick a track from the release to fill its title and, when available, its track number. FlacCompagnon opens a saved MusicBrainz release directly when all selected files share its ID. Changing the selection closes the lookup so that its result stays tied to the tracks it was opened for.

**Search online** searches MusicBrainz without a key. To include Discogs, open **Discogs token** in the search pop-in, enter a personal access token from Discogs settings and select **Save token**. The saved token lives in macOS Keychain, Windows Credential Manager or Linux Secret Service; the input never displays an existing secret. Linux needs an unlocked Secret Service provider.

**Forget token** removes the app's saved credential. To revoke the token itself, use Discogs settings. MusicBrainz remains available if the credential store is locked or unavailable. Closing or replacing a lookup while it is still waiting for the store cancels the pending Discogs request.

Tokens saved by older versions migrate automatically at startup. A failed migration keeps a recovery copy only in memory for the current session: unlock the system store and select **Retry secure storage** before closing the app. If browser cleanup fails, the panel warns that an old plaintext copy may remain; **Forget token** stays incomplete until cleanup succeeds. Removing the active browser entry cannot erase copies in older backups.

## Convert a selection

The two-arrow button in the top bar opens the **Convert** panel on the right.

Drop files or a folder directly on this panel to make an independent conversion list. Conversion becomes available when the imports finish. Clearing the list also discards pending imports. If tracks are already analyzed and selected, use **Add selected** to add them to that list.

Choose the output format, then the options available for it. Lossy formats expose a bitrate; FLAC exposes encoding effort. **Also copy other files** keeps covers, playlists and other non-audio files alongside the converted tracks. A loose track brings files from its own folder and the generated spectrogram folders. Dropping an album folder also includes its subfolders.

When the list and settings are right, select **Convert** and choose a destination folder. FlacCompagnon leaves the analysis list intact: conversion does not erase or replace the originals. Choose an empty folder for a new conversion: existing output files are preserved, names that differ only by case or equivalent Unicode spellings are rejected as duplicates, and symbolic links cannot redirect output outside the chosen folder. **Also copy other files** preserves existing outputs and skips the output folder when it is inside the source folder. Recognized audio tracks outside the conversion selection stay in the source folder. If a companion file cannot be copied, FlacCompagnon attempts the remaining files and reports the first error. The app runs one analysis, conversion or spectrogram batch at a time. **Cancel** also stops the companion copy and removes the outputs created by that batch. The conversion panel keeps details of failed files and tag warnings after the batch ends. It stays open during conversion so **Cancel** remains available. If you change the list or settings while choosing a destination, start the conversion again.

A preview paused by conversion resumes when the batch ends.

## Playback shortcuts

Use **Space** for play/pause, **Ctrl/Cmd + Right** for the next track and **Ctrl/Cmd + Left** for the previous track while the window is active. Text fields, buttons and sliders retain their own keyboard behavior. Key repeat does not skip through tracks.

Hardware media keys use the operating system’s media session, including while FlacCompagnon is in the background. They follow the same queue and track boundaries as the transport buttons. The operating system decides which active media application receives them.

## Generate a PDF report

The spectrogram above the table fills in as the charts for each track are computed. If the analysis includes a CRC32 checksum, the export verifies it before drawing. If chart generation fails, **Charts unavailable** replaces that track's preview. The selected track returns when the export ends.

Select one or more tracks, then choose **Generate PDF…** in **File → Export** or the context menu. Choose a destination to save a single document. Once the charts are drawn, the progress indicator shows **Writing PDF report…**. **Cancel** remains available while the pages are prepared and encoded. With several tracks, the PDF opens with a summary: totals, findings and a table of all tracks. Click a row to jump to that track. Each track has one page with its warnings, its measurements in four tables, and its spectrogram, waveform and loudness charts. The loudness curves leave gaps where a level could not be measured and show isolated measurements as points. A red field is the measurement behind a warning.

Tracks follow the table’s order, including selected rows hidden by a filter. The tables come from the analysis in the list; the charts are measured again from the audio files, which stay unchanged. If a file is missing, has changed since analysis or cannot be decoded, its page keeps the tables and explains why there are no charts. You can cancel; an existing PDF at that destination is then left as it was. File names in scripts other than Latin, Greek and Cyrillic appear as empty boxes.

## Generate PNG spectrograms

From the [command line](cli.md), `flaccompagnon track.flac --png track.png --json track.json` saves both exports. Use `--spectrograms` for one PNG per track beside the audio. The CLI requires `--force` to replace existing images.

Choose **Spectrograms → Generate Spectrograms** for native Rust PNGs. In **Spectrograms → Size**, choose **Standard (1200 × 627)** or **Large (1800 × 940)**. **Color** offers single-hue Blue (default), Green, Amber and Violet; two-hue Blue/Amber and Violet/Amber; three-hue Blue/Violet/Amber; and the historical Violet/Red/Yellow FFmpeg intensity palette. Choices survive restarts and apply to the next generation. The admitted uncompressed DSF/DFF DSD64/128 mono/stereo profile decodes natively; other applicable DSD profiles retain optional FFmpeg decoding. The legacy choice preserves the old palette’s hues, while spectral levels, FFT and layout remain native Rust: it does not make old/new images numerically interchangeable. See [Native PNG spectrograms](spectrograms.md).

## Listen to a track

The bottom bar is the player. Click a row’s play button, or select tracks and use the main button in the bar. While a track plays, the left of the bar shows its cover, title, artist and format; the total duration and size of the list return when playback stops. The strip to the left of the buttons scrolls the playing track’s level over the last few seconds; it stays flat when the system asks to reduce motion.

The playback queue is captured when playback starts. Of the tracks shown in the table, several selected tracks play in display order, one selected track starts there and continues down the list, and no selection starts at the top. Clicking Play on an unselected row starts there and continues through the displayed list. Changing the selection while playing does not change that queue. Previous and next follow the captured queue. Use the slider for volume and the progress bar to move through the track. The mute button preserves the slider level, including zero.

A row being opened shows a loading indicator and can be cancelled with its button or the main transport button. The footer starts only tracks visible through the current filter. A WebView reload stops playback and restores the retained native volume/mute instead of showing an inaccurate unmuted slider.

**Playback output** defaults to **PCM (DSD converted)**. For uncompressed DSF/DFF DSD64/128 mono/stereo, choose **Original DSD (DoP)**, select a compatible DAC and confirm its DoP support. Selecting another DAC clears that confirmation, including when you change devices in integer PCM mode. Use the refresh icon beside the device selector to update the list of outputs. Device enumeration is not proof of compatibility. DoP bypasses software volume: set the DAC level before Play. Mute, pause and seek remain available. Other sources and unavailable routes fail explicitly; there is no silent PCM fallback. Settings apply to the next track; the status names the transport actually opened. Native DAC/platform qualification remains separate from software tests.

Listening is particularly useful after a finding: locate the section an analysis highlights, then compare it with what you actually hear.

## Search a library

The **Filter…** field in the upper left narrows the list as you type. It searches the file name, information shown by the analysis and tags already read: artist, album, title, genre, catalogue number and more.

Enter several words to keep tracks containing each word in one piece of information. Clear the field to restore the full list. Exports keep the full list and apply the table’s current sort order. Shift-click and Shift-arrow select a range in the displayed table order, including when a filter is active.

## Save and resume later

Use **Save…** to save a CSV and a JSON report. Report updates and exports run one at a time so their writes cannot overlap. If the CSV is saved and the JSON export fails, FlacCompagnon reports both outcomes. The JSON keeps analysis results and the displayed track order; you can drop it back into FlacCompagnon later without running the analysis again. If a saved report fails to open, the current list and the error message stay visible. Identical repeated rows are combined. If two rows for the same path contain different measurements, the error names that path.

| Format | Contents                                                                                                                                                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV    | One row per track with selected measurements and flags in a fixed column order.                                                                                                                                                                |
| JSON   | Reloadable whole-track report with audio file characteristics, structured measurements, selected checks, finding details, fingerprints and saved album loudness. It includes the PCM and stereo measurements shown in Advanced when available. |
| PDF    | A printable selection of results and charts. Each track page includes the spectral rolloff when available.                                                                                                                                     |

The CSV leaves detection flags, clipping results and event counts empty for checks you skipped or files that failed to decode. A measured count of zero stays `0`. A completely silent track has no finite peak in decibels, so its two decibel peak cells remain empty.

For failed analyses, `status` reads `Error` and `analysis_error` gives the reason. Unknown sample rates, channel counts and durations stay blank. The inspector omits unknown durations. The bottom bar shows **≥** before a partial duration and only the size if no duration is available.

The results table, inspector and A/B comparison show a dash for unavailable clipping measurements.

For **Impulses** and **Dropouts**, a measured zero sorts with the counts. Skipped and unavailable checks sort last in either direction.

The CSV leaves `transcoding` and `lattice_score` empty when the AAC/MP3 search gives no result, including at 96 kHz. A completed search with no finding reports `false`. A DSD track checked only at the header keeps its unverified badge with status `Not analyzed` and empty detection flags.

The CSV keeps its columns in the same order across exports. Its last columns contain samples per channel, signed PCM min/max, raw PCM peak from those extrema, the global Side/Mid ratio and its state, raw Mid and Side energies, the noise floor estimate, the bitrate estimate and its basis, then `transcode_signatures`, `aac_confidence` and `analysis_error`. Missing measurements produce empty cells. The [Side/Mid state](stereo-balance.md#full-band-side-mid) distinguishes a finite ratio, identical channels and exact cancellation in mono. The JSON also includes the clipped sample count, check coverage, detailed findings and full paths.

The CSV and JSON capture analysis results. Tags and cover art are read from the audio files. Spectrogram and waveform images and inspector annotations use separate storage and exports. For measurements of a zoomed passage, use the inspector readout.

In the PDF, **Bandwidth for bitrate** shows **Not checked** when the bandwidth could not be measured, including on silent audio, or the lossy bitrate comparison is unavailable. **Normal** indicates a measured bandwidth consistent with the bitrate.

**Clipped samples** shows a dash when clipping was skipped or could not be measured. A measured count of zero still appears as `0`.

Drop a JSON report into the [web reader](https://craft-and-code.github.io/FlacCompagnon/en/report.html) to view it in your browser. The track heading includes the quality badges, detection badges and FLAC MD5 shield when the report provides them. Expand **Full analysis results → Source & integrity** to check the saved MD5 status or copy the file fingerprints.

To run a new analysis in your browser, open the [web FLAC analyzer](https://craft-and-code.github.io/FlacCompagnon/en/analyze/) and choose FLAC files or a folder. Your files stay in the browser. Double-click a completed track in the results table to open its measurements, waveform and spectrogram.

Extended M3U waits for pending tag reads, keeps tag labels on one line and uses the filename when the title tag is empty or unavailable. If a file path contains a line break, FlacCompagnon reports it and preserves any existing playlist at the destination.

For automated use, see [Using the CLI](cli.md). It provides the same analyses from a terminal and can write the same JSON format. Check the exit code as well as the report when scripting an export.

Reports record the decoder provenance used for their measurements. Older reports remain readable. When their audio files are added again, FlacCompagnon refreshes measurements made with an older decoder on affected floating-point WavPack, multichannel ALAC and DSD sources. A completed album loudness measurement survives a refresh of other checks on unchanged sources. Saving a report preserves the album measurement in JSON. The CSV column `album_integrated_lufs` stays empty when no measurement is available. Aède can use matching JSON measurements for normalized playback in Phémios. Adding or changing tracks retires the previous measurements for affected albums. Analyzing a track again also retires any historical measurement that still includes it after relocation. Use **Measure Album Loudness** to refresh them.

JSON reports have a 64 MiB size limit for import and export. FlacCompagnon saves large JSON reports without indentation when that brings them within the limit. Imported reports must be regular files. Updating an opened report preserves its filename, including a capitalized `.JSON` extension. Report, playlist and artwork exports replace their destination atomically and reject symbolic links.

FlacCompagnon checks which tracks are present each time you open a saved report. When you add or remove other rows, known missing files stay marked. Renaming a track requires a path free on disk and in the current list, including its missing rows. Use the presence check to refresh their status, or use **Locate** to search another folder. Matching uses file names and folder suffixes, not audio fingerprints; ambiguous matches and files already listed under another row remain unresolved. Current filenames appear after relocation, and earlier album measurements remain historical in exports. To verify the old measurements, remove each relocated row and add its file again for a fresh analysis.
