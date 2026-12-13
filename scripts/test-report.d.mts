export interface FileResult {
  file: string;
  code: number;
  pass: number;
  fail: number;
  skip: number;
  out: string;
  /** An earlier pass on identical code stood and the file did not run. */
  reused?: boolean;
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
  /** Each test bun printed as passed, exactly as printed, under the file that ran it; absent when none was. */
  passedByFile?: Record<string, string[]>;
  /** Each test bun printed as failed, exactly as printed, under its file, every one of them; absent when none was. */
  failedByFile?: Record<string, string[]>;
};
