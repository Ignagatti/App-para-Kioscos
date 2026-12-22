const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const distDir = path.join(__dirname, '..', 'electron-dist');

function minifyDir(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            minifyDir(full);
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            const src = fs.readFileSync(full, 'utf8');
            const out = esbuild.transformSync(src, {
                loader: 'js',
                minify: true,
                legalComments: 'none',
                target: 'node20',
            });
            fs.writeFileSync(full, out.code, 'utf8');
            console.log(`[minify] ${path.relative(distDir, full)} (${src.length} -> ${out.code.length} bytes)`);
        }
    }
}

minifyDir(distDir);
