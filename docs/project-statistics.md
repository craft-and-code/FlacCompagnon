# Project statistics

Snapshot generated on 2026-12-22T21:02:36+00:00.

- Source files: 725
- Physical lines: 97,488
- Nonblank lines: 92,724
- Commits reachable from HEAD: 364
- Crates: 5
- Published pages per language: 28
- Markdown files in docs/: 65

Physical lines include comments and blank lines. The scope covers authored engine, frontend, test, tool and website sources, including local uncommitted changes. Third-party dependencies, generated output, hidden files, Markdown, JSON, manifests, lockfiles and media are excluded. This total measures neither quality nor performance.

The commit count includes all HEAD ancestors and merges in the complete local history. It excludes uncommitted changes and does not represent the number of already published commits. No passing-test count is inferred from this inventory.

## By language

- CSS: 6,612
- HTML: 575
- JavaScript: 14,107
- Python: 579
- Rust: 51,141
- Shell: 244
- TypeScript: 24,230

## Source lines by crate

| Crate                     | Production | Tests  | Examples | Total  |
| ------------------------- | ---------- | ------ | -------- | ------ |
| flaccompagnon             | 6,433      | 3,044  | 0        | 9,477  |
| flaccompagnon-cli         | 768        | 1,175  | 0        | 1,943  |
| flaccompagnon-core        | 15,524     | 13,211 | 275      | 29,010 |
| flaccompagnon-services    | 5,090      | 3,649  | 49       | 8,788  |
| flaccompagnon-spectrogram | 1,527      | 478    | 0        | 2,005  |

## Rust tests by crate

| Crate                     | Unit | Integration | Doctests | Total active | Ignored | Registered |
| ------------------------- | ---- | ----------- | -------- | ------------ | ------- | ---------- |
| flaccompagnon             | 155  | 0           | 0        | 155          | 1       | 156        |
| flaccompagnon-cli         | 17   | 32          | 0        | 49           | 0       | 49         |
| flaccompagnon-core        | 478  | 107         | 7        | 592          | 2       | 594        |
| flaccompagnon-services    | 151  | 5           | 0        | 156          | 0       | 156        |
| flaccompagnon-spectrogram | 21   | 0           | 0        | 21           | 0       | 21         |
| **FlacCompagnon**         | 822  | 144         | 7        | 973          | 3       | 976        |

The inventory comes from the Cargo and rustdoc test harnesses on `aarch64-apple-darwin` with default features. It counts active and ignored tests. JavaScript and dependency suites are outside this total. The listing is independent of test execution results.

## Reproduce the inventory

The sites build independently from this retained repository snapshot. The optional maintainer command reuses Aède's source counter:

The command uses the sibling Aède checkout, cached Cargo dependencies and the installed npm tools.

```sh
python3 scripts/update-project-statistics.py
```

Scope: `core/`, `services/`, `spectrogram/`, `cli/`, `src/`, `src-tauri/`, `scripts/`, `tools/`, `site/`, `tests/`.

HEAD revision: `7c804df1c64c89fc5d1462af2c351b83f98668e4`.

[JSON](../../project-statistics.json)
