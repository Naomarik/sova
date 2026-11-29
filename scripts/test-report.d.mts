export interface FileResult {
  file: string;
  code: number;
  pass: number;
  fail: number;
  skip: number;
  out: string;
}
export interface Failure {
  name: string;
  file: string;
  message?: string;
}
export function bunReport(results: FileResult[]): {
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
  failures: Failure[];
  failingFiles: string[];
  ranFiles: string[];
};
