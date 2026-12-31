// Builds dist/meshrelay-<version>.tar.gz, the file that CloudTAK takes under
// Admin, Plugins: manifest.json and index.js, nothing else.
//
//     CLOUDTAK_DIR=/path/to/CloudTAK node scripts/bundle.mjs
//
// CLOUDTAK_DIR is a CloudTAK source folder in which `npm ci` was run in `app`.
// The build tools come from there, so that this repository needs none.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const NAME = 'meshrelay';
/** What CloudTAK hands to a plugin instead of the plugin bringing its own */
const SHARED = ['vue', 'vue-router', '@tak-ps/vue-tabler', 'maplibre-gl'];
const MAX_LOGO = 100_000;

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, NAME);
const dist = path.join(root, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// In a release, the tag has to say the same
const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined;
if (tag && tag !== `v${pkg.version}`) throw new Error(`Tag ${tag} does not match version ${pkg.version} in package.json`);

if (!process.env.CLOUDTAK_DIR) throw new Error('Set CLOUDTAK_DIR to a CloudTAK source folder');
const app = fs.realpathSync(path.join(process.env.CLOUDTAK_DIR, 'app'));
const require = createRequire(path.join(app, 'package.json'));
const tool = (id) => import(pathToFileURL(require.resolve(id)).href);
const { build } = await tool('vite');
const { default: vue } = await tool('@vitejs/plugin-vue');

const inside = (dir, file) => !path.relative(dir, file).startsWith('..');

const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
        {
            name: 'packages-from-cloudtak',
            enforce: 'pre',
            async resolveId(id, importer) {
                if (!importer || !inside(source, importer.split('?')[0])) return null;
                if (id.startsWith('.')) {
                    const file = path.resolve(path.dirname(importer.split('?')[0]), id.split('?')[0]);
                    if (!inside(source, file)) this.error(`${id} is CloudTAK's own code and cannot be in a bundle`);
                    return null;
                }
                if (SHARED.includes(id) || /^(\0|\/|[a-z]+:)/.test(id)) return null;
                return this.resolve(id, path.join(app, 'src', 'main.ts'), { skipSelf: true });
            },
        },
        vue(),
    ],
    build: {
        write: false,
        target: 'es2023',
        lib: { entry: path.join(source, 'index.ts'), formats: ['iife'], name: '__meshrelay', fileName: () => 'index.js' },
        rolldownOptions: {
            external: SHARED,
            output: {
                exports: 'named',
                globals: Object.fromEntries(SHARED.map((id) => [id, `globalThis.__CLOUDTAK__['${id}']`])),
            },
        },
    },
});

const files = [result].flat().flatMap((r) => r.output);
if (files.length !== 1) throw new Error(`Expected one file, got ${files.map((f) => f.fileName).join(', ')}`);
const index = `// MeshRelay for CloudTAK ${pkg.version}. ${pkg.license}. Source: ${pkg.homepage}\n${files[0].code}\nexport default __meshrelay.default;\n`;

const logo = `data:image/png;base64,${fs.readFileSync(path.join(source, 'lib', 'logo.png')).toString('base64')}`;
if (logo.length > MAX_LOGO) throw new Error('The logo is too large for the manifest');

const manifest = {
    name: NAME,
    version: pkg.version,
    description: 'MeshRelay dispatch console inside CloudTAK',
    author: pkg.author,
    license: pkg.license,
    homepage: pkg.homepage,
    logo,
    sha256: createHash('sha256').update(index).digest('hex'),
    cloudtak: `>=${pkg.cloudtak.minVersion}`,
};

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);
fs.writeFileSync(path.join(dist, 'index.js'), index);
fs.writeFileSync(path.join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 4)}\n`);
const archive = path.join(dist, `${NAME}-${pkg.version}.tar.gz`);
// Written here and not by `tar`, so that it holds no user names, dates or macOS
// extras, and the same source always gives the same file
const entry = (name) => {
    const data = fs.readFileSync(path.join(dist, name));
    const head = Buffer.alloc(512);
    const octal = (value, at, length) => head.write(value.toString(8).padStart(length - 1, '0'), at);
    head.write(name, 0);
    octal(0o644, 100, 8);
    octal(0, 108, 8);
    octal(0, 116, 8);
    octal(data.length, 124, 12);
    octal(0, 136, 12);
    head.write('        0', 148);
    head.write('ustar\0' + '00', 257);
    octal(head.reduce((sum, byte) => sum + byte, 0), 148, 7);
    return [head, data, Buffer.alloc((512 - data.length % 512) % 512)];
};
fs.writeFileSync(archive, gzipSync(Buffer.concat([...entry('manifest.json'), ...entry('index.js'), Buffer.alloc(1024)]), { level: 9 }));

const listed = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n').join(' ');
if (listed !== 'manifest.json index.js') throw new Error(`Unexpected files in the archive: ${listed}`);
console.log(`${archive}\nindex.js ${Math.round(index.length / 1024)} KiB, sha256 ${manifest.sha256}`);
