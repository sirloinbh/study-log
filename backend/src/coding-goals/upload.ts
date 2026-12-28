import type { Request, Response } from 'express';
import multer from 'multer';

import { maxFileBytes } from '../coding-goal-import.js';
import { checkUpload } from '../standard/files.js';
import { HttpError } from '../standard/http.js';

// One sheet of a workbook as rows of text; the first row is the header. Dates come as YYYY-MM-DD.
export type Sheet = { name: string; rows: string[][] };
// Reads an .xlsx file; a stand-in in tests (#425).
export type WorkbookReader = (file: Buffer) => Promise<Sheet[]>;

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: maxFileBytes, files: 1, fields: 8, parts: 10 },
}).single('file');

// Runs multer; what it refuses becomes a client error, as for the other uploads.
export async function receive(req: Request, res: Response) {
  try {
    await new Promise<void>((resolve, reject) =>
      upload(req, res, (error: unknown) => (error ? reject(error) : resolve())),
    );
  } catch (error) {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE')
      throw new HttpError(413, 'The file must be at most 2 MB');
    if (
      error instanceof multer.MulterError &&
      (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE')
    )
      throw new HttpError(400, 'Send one file in the file field');
    throw new HttpError(400, 'Could not read the uploaded file');
  }
  if (!req.file) throw new HttpError(400, 'Send an .xlsx file in the file field');
  return req.file.buffer;
}

export async function readSheets(read: WorkbookReader, file: Buffer) {
  // An .xlsx file is a zip archive; the type comes from the bytes (#747).
  if (!checkUpload(file, { maxBytes: maxFileBytes, allow: ['xlsx', 'zip'] }).ok)
    throw new HttpError(400, 'The file is not an .xlsx workbook');
  let sheets: Sheet[];
  try {
    sheets = await read(file);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Could not read the workbook. Is it a valid .xlsx file?');
  }
  if (sheets.length === 0) throw new HttpError(400, 'The workbook has no sheets');
  return sheets;
}
