#!/usr/bin/env node
// Erzeugt das Projekthandbuch als HTML, angelehnt an scripts/asciidoctor.mts im Beispiel
// der Vorlesung.
// Aufruf:   pnpm run asciidoctor
// Ergebnis: extras/doc/html/projekthandbuch.html (git-ignoriert)

// https://github.com/asciidoctor/asciidoctor.js
// https://asciidoctor.org

import { Extensions, convertFile, getVersion } from '@asciidoctor/core';
import { join } from 'node:path';
// asciidoctor-kroki wandelt die eingebundenen PlantUML-Diagramme ueber den Kroki-Server
// (https://kroki.io) in SVG-Grafiken um; dafuer ist eine Internetverbindung noetig
import { register } from 'asciidoctor-kroki';
import url from 'node:url';

console.log(`Asciidoctor.js ${getVersion()}`);

const registry = Extensions.create();
register(registry);

const options = {
    safe: 'safe',
    attributes: { linkcss: true },
    base_dir: 'extras/doc',
    to_dir: 'html',
    mkdirs: true,
    extension_registry: registry,
};
await convertFile(join('extras', 'doc', 'projekthandbuch.adoc'), options);

const basedir = url.fileURLToPath(new URL('.', import.meta.url));
console.log(`HTML-Datei ${join(basedir, '..', 'extras', 'doc', 'html', 'projekthandbuch.html')}`);
