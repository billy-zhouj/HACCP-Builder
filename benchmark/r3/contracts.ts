// R3-0 design boundary only. No runtime imports or persistence.
export type Ref = string;
type Scope = Readonly<{tenant:Ref;plan:Ref;product:Ref;scenario:Ref}>;
type Source = Readonly<{kind:'field'|'anchor'|'event'|'enterprise'|'inference';locator:string;revision:string}>;
export type Fact = Readonly<{id:Ref;subject:Ref;predicate:string;value:string|number|boolean|null;unit?:string;state:'explicit'|'confirmed'|'inferred'|'unknown'|'conflict';polarity:'positive'|'negative'|'uncertain';alternativeGroup?:Ref;sources:readonly Source[]}>;
export type Edge = Readonly<{id:Ref;from:Ref;to:Ref;kind:'input'|'flow'|'contact'|'rework'|'control';basis:readonly Ref[];confirmed:boolean}>;
export type Snapshot = Readonly<{scope:Scope;revision:string;entities:Readonly<Record<Ref,string>>;facts:readonly Fact[];edges:readonly Edge[]}>;
type Version = Readonly<{engine:string;knowledge:string;framework:string;market:string;asOf:string}>;
export type Evidence = Readonly<{id:Ref;level:'E1'|'E2'|'E3'|'E4'|'E5';source:string;section:string;version:string;market:string;validFrom?:string;validUntil?:string;review:string}>;
export type Rule = Readonly<{id:Ref;version:string;scope:string;concept:Ref;mechanism:Ref;requires:readonly Ref[];excludes:readonly Ref[];questions:readonly string[];controls:readonly Ref[];evidence:readonly Ref[];status:'draft'|'review'|'released'|'retired';reviewer?:Ref}>;
export type Finding = Readonly<{id:Ref;step?:Ref;originalHazard?:Ref;concept?:Ref;mechanism?:Ref;state:'identified'|'candidate'|'conditional'|'unknown'|'excluded'|'uncovered'|'conflict'|'decided'|'reassess';facts:readonly Ref[];path:readonly Ref[];controls:readonly Ref[];rules:readonly Ref[];evidence:readonly Ref[];reason:string;questions:readonly string[];suggestion:string}>;
type Result = Readonly<{scope:Scope;revision:string;version:Version;findings:readonly Finding[]}>;
export interface Engine {
 adapt(input:Readonly<{scope:Scope;revision:string;kind:'plan'|'upload'|'event';payload:unknown}>):Snapshot;
 analyze(snapshot:Snapshot,version:Version):Result;
 review(expected:Result,recorded:Snapshot):Result;
 diff(before:Snapshot,after:Snapshot,version:Version):ReadonlyArray<{impact:'direct'|'related'|'new'|'uncertain';finding:Finding}>;
}
export type Decision = Readonly<{scope:Scope;actor:Ref;finding:Ref;expectedRevision:string;idempotencyKey:string;choice:'accept'|'edit'|'decline'|'defer';reason?:string;replacement?:string}>;
