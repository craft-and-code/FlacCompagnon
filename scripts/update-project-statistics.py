#!/usr/bin/env python3
"""Refresh the bilingual website snapshot using the shared Aède counters."""

import importlib.util
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PUBLISHER = ROOT.parent / "aede/tools/publish-sibling-statistics.py"
KINDS = ("unit", "integration", "documentation")


def run(*arguments):
    return subprocess.check_output(arguments, cwd=ROOT, text=True, stderr=subprocess.STDOUT)


def workspace_packages():
    metadata = json.loads(run("cargo", "metadata", "--locked", "--offline", "--no-deps", "--format-version", "1"))
    members = set(metadata["workspace_members"])
    return [package for package in metadata["packages"] if package["id"] in members]


def source_by_crate(stats, crates):
    rows = {}
    for name, folder in sorted(crates.items()):
        sources = {
            path: stats.read_bytes(path) for path in stats.files_under(folder)
            if path.suffix in stats.LANGUAGES
        }
        test_paths = stats.test_only_paths(sources)
        counts = {kind: stats.empty_count() for kind in ("production", "tests", "examples")}
        for path, contents in sources.items():
            kind = stats.category(path, ROOT, test_paths)
            stats.add_count(counts[kind], stats.line_counts(contents, path))
        rows[name] = counts
    return rows


def library_artifacts(messages):
    # Tauri declares explicit library crate types instead of Cargo's default "lib".
    for line in messages.splitlines():
        artifact = json.loads(line)
        if artifact.get("reason") == "compiler-artifact":
            kinds = artifact["target"]["kind"]
            if {"rlib", "dylib", "staticlib", "cdylib"}.intersection(kinds):
                kinds.append("lib")
        yield json.dumps(artifact)


def inventory(stats, crates, doc_owners):
    build = ["cargo", "test", "--workspace", "--locked", "--offline"]
    messages = stats.run([*build, "--no-run", "--message-format=json-render-diagnostics"], ROOT, progress=True)
    artifacts = stats.unit_executables("\n".join(library_artifacts(messages)), crates, include_integration=True)
    rows = {
        name: {kind: {"active": 0, "ignored": 0, "registered": 0} for kind in KINDS}
        for name in sorted(crates)
    }

    def add(crate, kind, registered, ignored):
        if not ignored <= registered:
            raise ValueError(f"{crate} has ignored {kind} tests absent from its full listing")
        counts = rows[crate][kind]
        counts["active"] += len(registered - ignored)
        counts["ignored"] += len(ignored)
        counts["registered"] += len(registered)

    for artifact in artifacts:
        executable = artifact["executable"]
        add(artifact["crate"], artifact["kind"],
            stats.listed_tests(run(executable, "--list")),
            stats.listed_tests(run(executable, "--list", "--ignored")))

    docs = [*build, "--doc", "--color", "never", "--verbose", "--", "--list"]
    registered = stats.documented_tests(run(*docs), doc_owners)
    ignored = stats.documented_tests(run(*docs, "--ignored"), doc_owners)
    if set(registered) != set(ignored):
        raise ValueError("Cargo reported different doctest targets between listings")
    for target in registered:
        add(doc_owners[target], "documentation", registered[target], ignored[target])
    return {"by_crate": rows, "rustc": run("rustc", "-Vv").strip(), "default_features": True}


def table(heading, rows):
    return "\n".join(
        "| " + " | ".join(map(str, row)) + " |"
        for row in (heading, ("---",) * len(heading), *rows)
    )


def add_details(path, report, french):
    documentation = report["documentation"]
    crates = report["by_crate"]
    tests = report["rust_tests"]
    number = lambda n: f"{n:,}".replace(",", " ") if french else f"{n:,}"
    count_lines = [
        f"- Crates : {len(crates)}",
        f"- Pages publiées par langue : {documentation['published_pages_per_language']}",
        f"- Fichiers Markdown dans docs/ : {documentation['markdown_files']}",
    ] if french else [
        f"- Crates: {len(crates)}",
        f"- Published pages per language: {documentation['published_pages_per_language']}",
        f"- Markdown files in docs/: {documentation['markdown_files']}",
    ]
    contents = path.read_text(encoding="utf-8")
    main, reproduction = contents.split("\n## " + ("Reproduire le relevé" if french else "Reproduce the inventory"), 1)
    main = main.replace("\n\nLes lignes physiques" if french else "\n\nPhysical lines",
                        "\n" + "\n".join(count_lines) + ("\n\nLes lignes physiques" if french else "\n\nPhysical lines"), 1)
    source_rows = []
    for name, metrics in crates.items():
        values = [metrics[kind]["physical_lines"] for kind in ("production", "tests", "examples")]
        source_rows.append((name, *(number(n) for n in (*values, sum(values)))))
    test_rows = []
    totals = [0] * 6
    for name, kinds in tests["by_crate"].items():
        active = [kinds[kind]["active"] for kind in KINDS]
        counts = [*active, sum(active), *(sum(kinds[kind][field] for kind in KINDS) for field in ("ignored", "registered"))]
        totals = [left + right for left, right in zip(totals, counts)]
        test_rows.append((name, *(number(n) for n in counts)))
    test_rows.append(("**FlacCompagnon**", *(number(n) for n in totals)))
    host = next(line.removeprefix("host: ") for line in tests["rustc"].splitlines() if line.startswith("host: "))
    sections = [
        "## Lignes par crate" if french else "## Source lines by crate",
        table(("Crate", "Production", "Tests", "Exemples" if french else "Examples", "Total"), source_rows),
        "## Tests Rust par crate" if french else "## Rust tests by crate",
        table(("Crate", "Unitaires", "Intégration", "Doctests", "Total actifs", "Ignorés", "Enregistrés") if french
              else ("Crate", "Unit", "Integration", "Doctests", "Total active", "Ignored", "Registered"), test_rows),
        (f"L’inventaire provient des exécutables Cargo et de rustdoc sur `{host}`, avec les fonctionnalités par défaut. "
         "Il compte les tests actifs et ignorés. Les tests JavaScript et les suites des dépendances sont hors de ce total. "
         "La liste des tests est indépendante des résultats d’exécution." if french else
         f"The inventory comes from the Cargo and rustdoc test harnesses on `{host}` with default features. "
         "It counts active and ignored tests. JavaScript and dependency suites are outside this total. "
         "The listing is independent of test execution results."),
        "## Reproduire le relevé" if french else "## Reproduce the inventory",
    ]
    prerequisites = ("La commande utilise le dépôt Aède voisin, les dépendances Cargo en cache et les outils npm déjà installés."
                     if french else "The command uses the sibling Aède checkout, cached Cargo dependencies and the installed npm tools.")
    reproduction = reproduction.replace(
        "\n\n```sh\npython3 ../aede/tools/publish-sibling-statistics.py --root . --project flaccompagnon",
        f"\n\n{prerequisites}\n\n```sh\npython3 scripts/update-project-statistics.py",
    )
    path.write_text(main.rstrip() + "\n\n" + "\n\n".join(sections) + reproduction, encoding="utf-8")


def main():
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("sibling_statistics", PUBLISHER)
    publisher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(publisher)
    stats = publisher.stats
    packages = workspace_packages()
    crates = {package["name"]: Path(package["manifest_path"]).parent for package in packages}
    # Cargo names doc harnesses after their library target, which can differ from the package.
    doc_owners = {target["name"]: package["name"] for package in packages
                  for target in package["targets"] if target["doctest"]}
    docs_per_language = int(run(
        "node", "--input-type=module", "-e",
        "import { pages } from './scripts/site/catalog.mjs'; console.log(pages.length + 1);",
    ))
    rust_tests = inventory(stats, crates, doc_owners)
    publisher.publish(ROOT, "flaccompagnon")
    path = ROOT / "site/project-statistics.json"
    report = json.loads(path.read_text(encoding="utf-8"))
    report["documentation"] = {
        "markdown_files": sum(path.suffix == ".md" for path in stats.files_under(ROOT / "docs")),
        "published_pages_per_language": docs_per_language,
    }
    report["by_crate"] = source_by_crate(stats, crates)
    report["rust_tests"] = rust_tests
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for language, scope in ((False, "docs"), (True, "docs/fr")):
        add_details(ROOT / scope / "project-statistics.md", report, language)
    subprocess.run(
        ["npx", "--no-install", "prettier", "--write",
         "docs/project-statistics.md", "docs/fr/project-statistics.md"],
        cwd=ROOT, check=True,
    )


if __name__ == "__main__":
    main()
