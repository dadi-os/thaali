/** A file the viewer can show, from the box. */
export type FileSource = {
  /** Names the file's cached reads; it changes when the bytes do. */
  key: string;
  name: string;
  mediaType: string;
  size: number;
  /** What an image or PDF is loaded from; called only when the file is drawn. */
  url: () => string;
  /** The file as text. */
  loadText: () => Promise<string>;
  /** The file's bytes, for saving it. */
  loadBlob: () => Promise<Blob>;
};
