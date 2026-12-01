/**
 * Renders pdfmake's document definition (pdf.ts) as a PDF's bytes. pdfmake, its Roboto and Courier are part of the
 * single file like everything else, but loaded only once a PDF is first made: the import below runs them then.
 */
export async function renderPdf(definition: Record<string, unknown>): Promise<Uint8Array<ArrayBuffer>> {
  const pdfMake = await loaded();
  const buffer = await pdfMake.createPdf(definition).getBuffer();
  return new Uint8Array(buffer);
}

let pdfMakePromise: Promise<typeof import("pdfmake/build/pdfmake").default> | undefined;

function loaded() {
  pdfMakePromise ??= (async () => {
    const [{ default: pdfMake }, { default: vfs }, { default: courier }] = await Promise.all([
      import("pdfmake/build/pdfmake"),
      import("pdfmake/build/vfs_fonts"),
      import("pdfmake/build/standard-fonts/Courier"),
    ]);
    pdfMake.addVirtualFileSystem(vfs);
    pdfMake.addFontContainer(courier);
    return pdfMake;
  })();
  return pdfMakePromise;
}
