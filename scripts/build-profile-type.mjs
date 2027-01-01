import fs from 'node:fs/promises';
import path from 'node:path';
import opentype from '@shuding/opentype.js';

// Generated SVGs contain glyph outlines rather than external font references.
// Fonts are SIL OFL. Original editable SVGs remain in out/github-profile/source.
const directory = 'out/github-profile';
const fontDirectory = process.argv[2] || path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const parseFont = async (file) => {
  const bytes = await fs.readFile(path.join(fontDirectory, file));
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};
const display = await parseFont('DMSerifDisplay-Regular.ttf');
const body = await parseFont('Lato-Regular.ttf');
const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
for (const name of [
  'hero',
  'uav-mapping',
  'nextvision',
  'prinxora',
  'prinvesta',
  'work-heading',
  'apps-heading',
  'tools-heading',
  'work-heading-fr',
  'apps-heading-fr',
  'tools-heading-fr',
]) {
  const source = await fs.readFile(path.join(directory, 'source', `${name}.svg`), 'utf8');
  const svg = source.replaceAll('#b39bff', '#86d6ae').replaceAll('#ccf46b', '#86d6ae').replaceAll('#ffa66a', '#8db8f4').replaceAll('#9376b6', '#46846d').replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (_, attributes, encoded) => {
    const get = (key, fallback) =>
      attributes.match(new RegExp(`${key}="([^"]+)"`))?.[1] || fallback;
    const font = get('font-weight', '') === '700' ? display : body;
    const text = decode(encoded);
    const x = Number(get('x', '0'));
    const y = Number(get('y', '0'));
    const size = Number(get('font-size', '24'));
    const fill = get('fill', '#f5f6ef');
    const glyphs = font.getPath(text, x, y, size);
    const right = x + font.getAdvanceWidth(text, size);
    const available = name === 'hero' ? 920 : /Personal application|Flutter/.test(text) ? 475 : 760;
    if (right > available) throw new Error(`${name}: text overflows (${text})`);
    return `<path fill="${fill}" d="${glyphs.toPathData(2)}" aria-label="${escape(text)}"/>`;
  });
  await fs.writeFile(path.join(directory, 'assets', `${name}.svg`), svg);
  console.log(`Outlined typography: ${name}.svg`);
}
for (const name of ['python', 'pytorch', 'ros', 'docker', 'flutter']) {
  const file = path.join(directory, 'assets', `${name}.svg`);
  const svg = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, svg.replaceAll('#b39bff', '#86d6ae').replaceAll('#ccf46b', '#86d6ae').replaceAll('#ffa66a', '#8db8f4'));
}
