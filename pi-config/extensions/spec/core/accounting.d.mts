import type { Snapshot } from './capture.mjs';
export interface PromiseText { text:string; record:Record<string,unknown> }
export function writerKey(id:string,after:PromiseText|null):string;
export function draftWriterKey(root:string,draft:string,id:string):string|null;
export function draftKeys(root:string):Record<string,Record<string,string>>;
export interface Comparison { id:string; before:PromiseText|null; after:PromiseText|null; target:PromiseText|null }
export interface Obligation extends Comparison {
  key:string; comparisonKey:string; reasons:string[]; files:string[]; changed:boolean;
}
export interface DraftDebt {
  name:string; pin:string; ids:string[]; reason:string; selected:boolean; proposals?:string[];
  verification?:Record<string,{text:string;at?:string;current:boolean}[]>;
  keys:Record<string,string>; blockers:Record<string,string[]>;
}
export interface Accounting {ids:Obligation[]; drafts:DraftDebt[]; blockers:string[]}
export function account(input:{store:string; snapshot:Snapshot; selected?:string[]; source?:Accounting}):Promise<Accounting>;
export function advisory(input:{store:string; snapshot:Snapshot; ids?:string[]}):Obligation[];
