//! Draw the bar in the gap between the F and the lower edge of the app icon.

use std::cell::RefCell;

use block2::RcBlock;
use objc2::{rc::Retained, runtime::Bool, MainThreadMarker};
use objc2_app_kit::{
    NSApplication, NSAutoresizingMaskOptions, NSBezierPath, NSColor, NSImage, NSImageView,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

thread_local! {
    static ORIGINAL_ICON: RefCell<Option<Retained<NSImage>>> = const { RefCell::new(None) };
}

pub(super) fn update(progress: Option<u8>, failed: bool, badge: Option<u32>) {
    let Some(main_thread) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(main_thread);
    let tile = app.dockTile();
    let active = progress.and_then(|value| {
        ORIGINAL_ICON.with_borrow_mut(|original| {
            let continuing = original.is_some();
            if !continuing {
                *original = app.applicationIconImage();
            }
            original.clone().map(|icon| (value, icon, continuing))
        })
    });
    if let Some((progress, icon, continuing)) = active {
        let size = tile.size();
        let draw = RcBlock::new(move |bounds: NSRect| {
            icon.drawInRect(bounds);
            draw_bar(bounds, progress, failed);
            Bool::YES
        });
        let image = NSImage::imageWithSize_flipped_drawingHandler(size, false, &draw);
        // AppKit can expose its own stock view. Reuse an image view only
        // after we have installed our own progress view.
        let view = continuing
            .then(|| tile.contentView(main_thread))
            .flatten()
            .and_then(|view| view.downcast::<NSImageView>().ok());
        if let Some(view) = view {
            view.setImage(Some(&image));
        } else {
            let view = NSImageView::imageViewWithImage(&image, main_thread);
            view.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), size));
            view.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable
                    | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            tile.setContentView(Some(&view));
        }
        tile.display();
    } else if let Some(icon) = ORIGINAL_ICON.with_borrow_mut(Option::take) {
        tile.setContentView(None);
        // The unbundled dev build gets its icon from Tauri at startup.
        // Explicitly restore that image when returning to the standard tile.
        // SAFETY: AppKit is on the main thread and receives a retained image.
        unsafe { app.setApplicationIconImage(Some(&icon)) };
    }
    let label = badge
        .filter(|&count| count > 0)
        .map(|count| NSString::from_str(&count.to_string()));
    tile.setBadgeLabel(label.as_deref());
}

fn draw_bar(bounds: NSRect, progress: u8, failed: bool) {
    // At 128 px, the artwork's lower gap runs from y=6 to y=32
    // in the unflipped AppKit coordinate system.
    let track = NSRect::new(
        NSPoint::new(
            bounds.origin.x + bounds.size.width * 0.26,
            bounds.origin.y + bounds.size.height * 0.155,
        ),
        NSSize::new(bounds.size.width * 0.48, bounds.size.height * 0.065),
    );
    NSColor::whiteColor().colorWithAlphaComponent(0.28).set();
    fill_rounded(track);

    let color = if failed {
        NSColor::systemRedColor()
    } else {
        NSColor::controlAccentColor()
    };
    color.set();
    let mut fill = track;
    fill.size.width *= f64::from(progress) / 100.0;
    fill_rounded(fill);
}

fn fill_rounded(rect: NSRect) {
    let radius = rect.size.width.min(rect.size.height) / 2.0;
    NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(rect, radius, radius).fill();
}
