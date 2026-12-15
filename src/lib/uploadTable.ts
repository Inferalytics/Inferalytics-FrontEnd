import api from '../api';
import { columnsOf } from './columns';
import { csvRows, jsonRows, toCsv, type FileRow } from './fileRows';

/**
 * Upload a file and return the rows it holds, whatever its type. Excel is read by the server, so its
 * rows come back from there. JSON is sent as a table, because the server only matches tables to a plan.
 * A file without a table (a Word document) returns no rows.
 */
export async function uploadTable(file: File, batchId: string | null | undefined): Promise<{ rows: FileRow[]; rowCount: number; columnCount: number }> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  let rows: FileRow[] = [];
  let sent = file;
  if (ext === 'csv') rows = csvRows(await file.text());
  if (ext === 'json') {
    let value: unknown;
    try { value = JSON.parse(await file.text()); } catch { throw new Error('It is not valid JSON.'); }
    rows = jsonRows(value);
    if (!rows.length) throw new Error('It has no list of rows to use as a table.');
    const columns = [...new Set(rows.flatMap(r => columnsOf(r)))];
    sent = new File([toCsv(rows, columns)], file.name.replace(/\.json$/i, ' (from JSON).csv'), { type: 'text/csv' });
  }
  const res = await api.uploadFile(sent, batchId);
  if (ext === 'xlsx' || ext === 'xls') {
    const records = (await api.retrieveData()).data?.records ?? [];
    rows = jsonRows(records.find(r => r.id === res.data?.id)?.data_content);
  }
  return { rows, rowCount: res.data?.row_count || rows.length, columnCount: res.data?.column_count || (rows[0] ? columnsOf(rows[0]).length : 0) };
}
