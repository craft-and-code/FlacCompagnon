# Project statistics

Snapshot generated on 2026-12-22T23:04:26+00:00.

- Source files: 729
- Physical lines: 98,295
- Nonblank lines: 93,479
- Commits reachable from HEAD: 366
- Crates: 5
- Published pages per language: 28
- Markdown files in docs/: 67

Physical lines include comments and blank lines. The scope covers authored engine, frontend, test, tool and website sources, including local uncommitted changes. Third-party dependencies, generated output, hidden files, Markdown, JSON, manifests, lockfiles and media are excluded. This total measures neither quality nor performance.

The commit count includes all HEAD ancestors and merges in the complete local history. It excludes uncommitted changes and does not represent the number of already published commits. No passing-test count is inferred from this inventory.

## By language

- CSS: 6,595
- HTML: 575
- JavaScript: 14,318
- Python: 579
- Rust: 51,673
- Shell: 244
- TypeScript: 24,311

## Source lines by crate

| Crate                     | Production | Tests  | Examples | Total  |
| ------------------------- | ---------- | ------ | -------- | ------ |
| flaccompagnon             | 6,458      | 3,060  | 0        | 9,518  |
| flaccompagnon-cli         | 773        | 1,200  | 0        | 1,973  |
| flaccompagnon-core        | 15,769     | 13,385 | 275      | 29,429 |
| flaccompagnon-services    | 5,103      | 3,678  | 49       | 8,830  |
| flaccompagnon-spectrogram | 1,527      | 478    | 0        | 2,005  |

## Rust tests by crate

| Crate                     | Unit | Integration | Doctests | Total active | Ignored | Registered |
| ------------------------- | ---- | ----------- | -------- | ------------ | ------- | ---------- |
| flaccompagnon             | 156  | 0           | 0        | 156          | 1       | 157        |
| flaccompagnon-cli         | 18   | 32          | 0        | 50           | 0       | 50         |
| flaccompagnon-core        | 484  | 109         | 7        | 600          | 2       | 602        |
| flaccompagnon-services    | 153  | 5           | 0        | 158          | 0       | 158        |
| flaccompagnon-spectrogram | 21   | 0           | 0        | 21           | 0       | 21         |
| **FlacCompagnon**         | 832  | 146         | 7        | 985          | 3       | 988        |

The inventory comes from the Cargo and rustdoc test harnesses on `aarch64-apple-darwin` with default features. It counts active and ignored tests. JavaScript and dependency suites are outside this total. The listing is independent of test execution results.

## Reproduce the inventory

The sites build independently from this retained repository snapshot. The optional maintainer command reuses Aède's source counter:

The command uses the sibling Aède checkout, cached Cargo dependencies and the installed npm tools.

```sh
python3 scripts/update-project-statistics.py
```

Scope: `core/`, `services/`, `spectrogram/`, `cli/`, `src/`, `src-tauri/`, `scripts/`, `tools/`, `site/`, `tests/`.

HEAD revision: `d590a3de783cceff6ee6214bfe1e5333bcd83ec1`.

[JSON](../../project-statistics.json)
