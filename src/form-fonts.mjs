// The fonts the PDFs embed, served from our own site. Each is committed
// gzip-compressed (openspec change self-host-form-fonts, design D1): `sha256`
// is that of the decompressed font, `bytes` the committed file's size, which is
// what gets downloaded.
const font = (name, sha256, bytes) => Object.freeze({ url: `src/fonts/${name}.ttf.gz`, sha256, bytes });

export const FORM_FONTS = Object.freeze({
  sc: font("NotoSansSC-Regular", "d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16", 6289343),
  tc: font("NotoSansTC-Regular", "add35d53f70727657b4509531677c4e3712b67df3d54661efdee5d3a0c16d954", 4252148),
  latin: font("NotoSans-Regular", "fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614", 300819),
  latinBold: font("NotoSans-Bold", "13a813c49624ae3ba3c5c6e72c5ebffc4b9e1e6ea32f421c04069b037c6ad431", 310962),
});
