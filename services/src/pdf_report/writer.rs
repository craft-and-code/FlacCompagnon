//! Turns laid-out pages into PDF bytes. Nothing here decides a position.

use super::charts::Picture;
use super::page::{Color, Item, Page, Rect, Style, HEIGHT, WIDTH};
use super::text::{Fonts, Weight};
use super::{ReportInfo, ReportTrack};
use flaccompagnon_core::spectrogram::NOTO_SANS;
use krilla::annotation::{LinkAnnotation, Target};
use krilla::color::rgb;
use krilla::destination::{Destination, XyzDestination};
use krilla::geom::{Path, PathBuilder, Point, Rect as PdfRect, Size, Transform};
use krilla::image::{BitsPerComponent, CustomImage, Image, ImageColorspace};
use krilla::metadata::Metadata;
use krilla::outline::{Outline, OutlineNode};
use krilla::page::PageSettings;
use krilla::paint::{Fill, LineJoin, Stroke, StrokeDash};
use krilla::surface::Surface;
use krilla::text::{Font, GlyphId, KrillaGlyph, Tag};
use krilla::Document;
use std::sync::Arc;

/// Raw pixels handed over without a PNG round trip. Hashing the track index
/// keeps the library from reading megabytes to tell two pictures apart.
#[derive(Clone)]
struct Pixels {
    index: usize,
    picture: Arc<Picture>,
}

impl std::hash::Hash for Pixels {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.index.hash(state);
    }
}

impl CustomImage for Pixels {
    fn color_channel(&self) -> &[u8] {
        &self.picture.pixels
    }
    fn alpha_channel(&self) -> Option<&[u8]> {
        None
    }
    fn bits_per_component(&self) -> BitsPerComponent {
        BitsPerComponent::Eight
    }
    fn size(&self) -> (u32, u32) {
        (self.picture.width, self.picture.height)
    }
    fn icc_profile(&self) -> Option<&[u8]> {
        None
    }
    fn color_space(&self) -> ImageColorspace {
        ImageColorspace::Rgb
    }
}

struct Pen<'a> {
    fonts: &'a Fonts,
    faces: &'a [Font; 3],
}

impl Pen<'_> {
    fn text(&self, surface: &mut Surface<'_>, x: f32, y: f32, style: Style, text: &str) {
        let [regular, semibold, bold] = self.faces;
        let face = match style.weight {
            Weight::Regular => regular,
            Weight::Semibold => semibold,
            Weight::Bold => bold,
        };
        let glyphs: Vec<_> = self
            .fonts
            .glyphs(style.weight, text)
            .into_iter()
            .map(|glyph| {
                let id = GlyphId::new(glyph.id);
                KrillaGlyph::new(id, glyph.advance, 0.0, 0.0, 0.0, glyph.range, None)
            })
            .collect();
        fill(surface, style.color);
        let start = Point::from_xy(x, y);
        surface.draw_glyphs(start, &glyphs, face.clone(), text, style.size, false);
    }

    fn item(
        &self,
        surface: &mut Surface<'_>,
        item: &Item,
        tracks: &[ReportTrack<'_>],
    ) -> Result<(), String> {
        match item {
            Item::Text { x, y, style, text } => self.text(surface, *x, *y, *style, text),
            Item::Fill(area, color) => {
                fill(surface, *color);
                draw(surface, rectangle(*area));
            }
            Item::Frame(area, color) => {
                stroke(surface, *color, 0.7, false);
                draw(surface, rectangle(*area));
            }
            Item::Line {
                points,
                color,
                width,
                dashed,
            } => {
                stroke(surface, *color, *width, *dashed);
                draw(surface, outline(points, false));
            }
            Item::Shape(points, color) => {
                fill(surface, *color);
                draw(surface, outline(points, true));
            }
            Item::Spectrogram(area, index) => {
                let charts = tracks.get(*index).and_then(|t| t.charts.as_ref().ok());
                if let Some((charts, size)) = charts.zip(Size::from_wh(area.w, area.h)) {
                    let pixels = Pixels {
                        index: *index,
                        picture: charts.picture.clone(),
                    };
                    let image = Image::from_custom(pixels, false)?;
                    surface.push_transform(&Transform::from_translate(area.x, area.y));
                    surface.draw_image(image, size);
                    surface.pop();
                }
            }
            // Links belong to the page, not to its drawing.
            Item::Link(..) => {}
        }
        Ok(())
    }
}

fn paint(color: Color) -> krilla::paint::Paint {
    let [red, green, blue] = color;
    rgb::Color::new(red, green, blue).into()
}

fn fill(surface: &mut Surface<'_>, color: Color) {
    surface.set_stroke(None);
    surface.set_fill(Some(Fill {
        paint: paint(color),
        ..Default::default()
    }));
}

fn stroke(surface: &mut Surface<'_>, color: Color, width: f32, dashed: bool) {
    surface.set_fill(None);
    surface.set_stroke(Some(Stroke {
        paint: paint(color),
        width,
        line_join: LineJoin::Round,
        dash: dashed.then(|| StrokeDash {
            array: vec![4.0, 2.5],
            offset: 0.0,
        }),
        ..Default::default()
    }));
}

fn draw(surface: &mut Surface<'_>, path: Option<Path>) {
    if let Some(path) = path {
        surface.draw_path(&path);
    }
}

fn rectangle(area: Rect) -> Option<Path> {
    let mut path = PathBuilder::new();
    path.push_rect(PdfRect::from_xywh(area.x, area.y, area.w, area.h)?);
    path.finish()
}

fn outline(points: &[(f32, f32)], close: bool) -> Option<Path> {
    let mut path = PathBuilder::new();
    let (first, rest) = points.split_first()?;
    path.move_to(first.0, first.1);
    for point in rest {
        path.line_to(point.0, point.1);
    }
    if close {
        path.close();
    }
    path.finish()
}

fn top_of(page: usize) -> XyzDestination {
    XyzDestination::new(page, Point::from_xy(0.0, 0.0))
}

pub(super) fn encode(
    pages: &[Page],
    tracks: &[ReportTrack<'_>],
    info: &ReportInfo<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<Vec<u8>>, String> {
    if cancelled() {
        return Ok(None);
    }
    let fonts = Fonts::new()?;
    let face = |weight: Weight| {
        let axis = [(Tag::new(b"wght"), weight.axis())];
        Font::new_variable(NOTO_SANS.to_vec().into(), 0, &axis)
            .ok_or("The report font could not be read.")
    };
    let [regular, semibold, bold] = Weight::ALL;
    let faces = [face(regular)?, face(semibold)?, face(bold)?];
    let pen = Pen {
        fonts: &fonts,
        faces: &faces,
    };
    let mut document = Document::new();
    for page in pages {
        if cancelled() {
            return Ok(None);
        }
        let size = PageSettings::from_wh(WIDTH, HEIGHT).ok_or("Invalid page size.")?;
        let mut sheet = document.start_page_with(size);
        let mut surface = sheet.surface();
        for item in &page.items {
            pen.item(&mut surface, item, tracks)?;
        }
        surface.finish();
        for item in &page.items {
            let Item::Link(area, target) = item else {
                continue;
            };
            if let Some(area) = PdfRect::from_xywh(area.x, area.y, area.w, area.h) {
                let target = Target::Destination(Destination::Xyz(top_of(*target)));
                sheet.add_annotation(LinkAnnotation::new(area, target).into());
            }
        }
        sheet.finish();
    }
    // Bookmarks: the summary, when there is one, then every track by name.
    let opening = pages.len().saturating_sub(tracks.len());
    let mut outline = Outline::new();
    if opening > 0 {
        outline.push_child(OutlineNode::new("Summary".into(), top_of(0)));
    }
    for (index, track) in tracks.iter().enumerate() {
        if cancelled() {
            return Ok(None);
        }
        let name = super::text::clean(&track.analysis.file_name);
        outline.push_child(OutlineNode::new(name, top_of(opening + index)));
    }
    document.set_outline(outline);
    document.set_metadata(
        Metadata::new()
            .title("Audio check report".into())
            .creator(info.generator.into())
            .language("en".into()),
    );
    if cancelled() {
        return Ok(None);
    }
    let result = document.finish();
    if cancelled() {
        return Ok(None);
    }
    result.map(Some).map_err(|error| format!("{error:?}"))
}
