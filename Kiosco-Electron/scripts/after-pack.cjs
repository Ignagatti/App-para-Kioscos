const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(context) {
    const ext = context.electronPlatformName === 'win32' ? '.exe' : '';
    const executableName = context.packager.appInfo.productFilename + ext;
    const electronBinaryPath = path.join(context.appOutDir, executableName);

    console.log(`[afterPack] Aplicando Electron Fuses en: ${electronBinaryPath}`);

    await flipFuses(electronBinaryPath, {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableCookieEncryption]: true,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
        [FuseV1Options.OnlyLoadAppFromAsar]: true,
    });

    console.log('[afterPack] Electron Fuses aplicados correctamente.');
};
