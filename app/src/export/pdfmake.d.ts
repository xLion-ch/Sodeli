// pdfmake 0.3 ships no types: what pdfRender.ts uses of its browser build, as in its sources
// (node_modules/pdfmake/js/base.js, js/browser-extensions/index.js, js/OutputDocument.js).
declare module "pdfmake/build/pdfmake" {
  interface OutputDocument {
    getBuffer(): Promise<Uint8Array>;
  }
  interface PdfMake {
    addVirtualFileSystem(vfs: Record<string, string>): void;
    addFontContainer(container: object): void;
    createPdf(definition: Record<string, unknown>): OutputDocument;
  }
  const pdfMake: PdfMake;
  export default pdfMake;
}

declare module "pdfmake/build/vfs_fonts" {
  const vfs: Record<string, string>;
  export default vfs;
}

declare module "pdfmake/build/standard-fonts/Courier" {
  const container: object;
  export default container;
}
