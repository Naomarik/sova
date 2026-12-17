export interface BlobPin {hash:string; mode:number; size:number; oid?:string; unavailable?:true}
export type Inventory = Record<string, BlobPin>;
export interface Delta {path:string; before:BlobPin|null; after:BlobPin|null; kind:string}
export interface Baseline {
  root:string; head:string|null; target:string|null; base:string|null;
  files:Inventory; index:Inventory; drafts:string[]; skipped?:string[]; mapped?:string[]; git:boolean; digest:string;
}
export interface Snapshot extends Baseline {
  hasOrigin:boolean; old:Inventory; targetFiles:Inventory; deltas:Delta[]; bytesHashed:number;
}
export interface CaptureOptions {root:string; store:string; target?:string}
export interface CaptureCandidate {root?:string; tip:string; target:string; head:string; draftsDir?:string}
export function reviewRootAllowed(path:string):boolean;
export function captureBaseline(options:CaptureOptions):Promise<Baseline>;
export function captureSnapshot(options:CaptureOptions & {baseline?:Baseline|null; candidate?:CaptureCandidate}):Promise<Snapshot>;
export function readBlob(store:string,pin:BlobPin):Buffer;
export function restoreBlob(root:string,store:string,pin:BlobPin):boolean;
export function materialize(store:string,files:Inventory,dest:string):void;
