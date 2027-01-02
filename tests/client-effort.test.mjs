import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const loaded = () => {
  let def
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load(value) { def = value } } } })
  return def.factory(name => name === 'react' ? { createElement() {} } : {})
}
const store = value => {
  let snapshot = value
  const listeners = new Set()
  return { getSnapshot: () => snapshot, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) },
    set: next => { snapshot = next; for (const fn of [...listeners]) fn() } }
}
const levels = (...efforts) => ({ efforts: efforts.map(id => ({ id, name:id })), defaultEffort: efforts[0] })
const model = (id, reasoning) => ({ id, name:id, ...(reasoning ? { reasoning } : {}) })
const group = (id, ...models) => ({ id, name:id, models })
const route = (model, provider = 'fake') => ({ provider, model })
const deep = x => JSON.parse(JSON.stringify(x))
const stockGroups = [group('fake', model('a', levels('low','medium','high')), model('b', levels('low','high')), model('c', levels('off','minimal','max')), model('plain'))]
const make = ({ desired='medium', groups=stockGroups, children=[], ready=true, legacyGroups=[], nativeResult } = {}) => {
  const bindings = new Map(), dirs = new Map(), calls = [], cleanups = [], list = store({ phase:'ready', ids: [], byId: {} })
  const add = (id, row={}, current=route('a'), openState='open', inIds=true) => {
    const currentSession = store({ sessionId:id, removed:false, subagent:null, openState })
    const binding = { sessionId:id, session: { sessionId:id, ...currentSession } }
    bindings.set(id,binding)
    const d = { store: store({ current, pending:null, status:'ready', groups, failures:[] }),
      async select(selection) { calls.push({id, selection}); return nativeResult ? nativeResult(selection) : {ok:true} }, async load() { return this.store.getSnapshot() } }
    dirs.set(id,d)
    const s = list.getSnapshot()
    list.set({ ...s, ids: inIds ? [...s.ids.filter(x=>x!==id),id] : s.ids.filter(x=>x!==id), byId: {...s.byId,[id]: {id,...row}} })
    return d
  }
  add('root')
  for (const [id,row,asChild,inIds] of children) {
    add(id,row,route('a'),'open',inIds ?? true)
    if (asChild) bindings.get(id).address = { parentSessionId:'root' }
  }
  const catalogState = store({ status:ready?'ready':'loading', value:{groups}, error:null })
  class Resolver { directoryFor(id) { assert.equal(this, resolver); return dirs.get(id) } }
  const resolver = Object.assign(new Resolver(),{catalogState})
  const form = store({ status:'ready', writable:true, value:{ defaultReasoningEffort:desired } })
  const msForm = store({ status:'ready',value:{configGroups:legacyGroups} })
  const original = resolver.directoryFor
  const ctx = { modelDirectories:resolver, sessions:{ list, binding:id=>bindings.get(id), subagentAddress:id=>bindings.get(id)?.address },
    configForms: { get:name=>name==='model-switch'?msForm:form }, slots:{ inject(){}, register(){} }, locale:{register(){}},
    remote:{permissionPresets:{catalog:async()=>({ok:true,value:{options:[]}})},$on(){return ()=>{}}},
    effect(fn){const cleanup=fn(); if(typeof cleanup==='function') cleanups.push(cleanup);return cleanup},
    inject(keys,callback){if(keys.includes('modelDirectories')) callback(ctx)},
  }
  const start=()=>loaded().apply(ctx)
  start()
  return { add, list, resolver, original, dirs, bindings, form, calls, catalogState, msForm,
    choose: (id,selection)=>resolver.directoryFor(id).select(selection),
    configure(value){form.set({status:'ready',writable:true,value:{defaultReasoningEffort:value}})},
    dispose(){for (const stop of cleanups.splice(0).reverse()) stop()}, start,
  }
}

test('exact target ID and nearest tie choose higher; one native submission only', async () => {
  const h=make(); await h.choose('root',route('b')); assert.deepEqual(deep(h.calls),[{id:'root',selection:{...route('b'),reasoningEffort:'high'}}]);
  h.configure('low');await h.choose('root',route('b'));assert.equal(h.calls[1].selection.reasoningEffort,'low');h.dispose()
})
test('provider/model exact route identity, same model id under another provider is a change', async () => {
  const groups=[...stockGroups,group('other',model('a',levels('low','max')))]
  const h=make({groups,desired:'high'});await h.choose('root',route('a','other'));assert.equal(h.calls[0].selection.reasoningEffort,'max');h.dispose()
})
test('same route explicit manual effort and omitted follow-provider unchanged', async () => {
  const h=make(); for(const sel of [route('a'),{...route('a'),reasoningEffort:'low'},{...route('b'),reasoningEffort:'low'},{...route('b'),reasoningEffort:undefined}]) {await h.choose('root',sel); assert.equal(h.calls.at(-1).selection,sel)} h.dispose()
})
test('no reasoning, duplicate provider or model, unavailable route, invalid preference follow native', async () => {
  for(const groups of [stockGroups,[...stockGroups,group('fake',model('b',levels('low','high')))], [group('fake',model('a',levels('low')),model('b',levels('low')),model('b',levels('high')))]] ){
    const h=make({groups});const plain=route('plain'), missing=route('missing');await h.choose('root',plain);await h.choose('root',missing);assert.equal(h.calls[0].selection,plain);assert.equal(h.calls[1].selection,missing);if(groups!==stockGroups){const b=route('b');await h.choose('root',b);assert.equal(h.calls[2].selection,b)}h.dispose()
  }
  const h=make({desired:'unknown'});const sel=route('b');await h.choose('root',sel);assert.equal(h.calls[0].selection,sel);h.dispose()
})
test('highest, hidden off and provider-owned default off',async()=>{
  const h=make({desired:'highest-available'});await h.choose('root',route('c'));assert.equal(h.calls[0].selection.reasoningEffort,'max');h.dispose()
  const groups=[...stockGroups,group('deepseek-account',model('b',{...levels('off','low','high'),defaultEffort:'low'}),model('c',levels('off','low')))]
  const q=make({groups,desired:'off'});await q.choose('root',route('b','deepseek-account'));assert.equal(q.calls[0].selection.reasoningEffort,'low');await q.choose('root',route('c','deepseek-account'));assert.equal(q.calls[1].selection.reasoningEffort,'off');q.dispose()
})
test('known aliases and mixed advertised ordinal ladder, contradictory custom falls through',async()=>{
  const groups=[group('fake',model('a',levels('low')),model('alias',levels('med','extra-high')),model('mixed',levels('low','middle-custom','max')),model('unknown',levels('unmapped-a','unmapped-b')),model('badorder',levels('high','custom','low')))]
  const h=make({groups,desired:'medium'});await h.choose('root',route('alias'));assert.equal(h.calls[0].selection.reasoningEffort,'med');h.configure('high');await h.choose('root',route('mixed'));assert.equal(h.calls[1].selection.reasoningEffort,'middle-custom');h.configure('medium');await h.choose('root',route('unknown'));assert.equal(h.calls.at(-1).selection.reasoningEffort,'unmapped-b');const sel=route('badorder');await h.choose('root',sel);assert.equal(h.calls.at(-1).selection,sel);h.dispose()
})
test('custom equal distance takes higher rank',async()=>{
  const groups=[group('fake', model('a',levels('low')),model('b',levels('low','first-custom','second-custom','max')))]
  const h=make({groups,desired:'high'});await h.choose('root',route('b'));assert.equal(h.calls[0].selection.reasoningEffort,'second-custom');h.dispose()
})
test('side, subagent, rewind, parent, orphan and unknown sessions cannot be patched',async()=>{
  const children=[['side',{origin:'side'}],['child',{origin:'subagent'}],['rewind',{origin:'rewind'}],['parent',{parentId:'root'}],['legacy',{parentSessionId:'root'}],['address',{},true],['orphan',{},false,false]]
  const h=make({children});for (const [id] of children){const sel=route('b');await h.choose(id,sel);assert.equal(h.calls.at(-1).selection,sel);assert.equal(h.dirs.get(id).store.getSnapshot().groups,stockGroups)}h.dispose()
})
test('local view changes only non-current alternatives, /model explicit selection receives local default and cache stable',async()=>{
  const h=make();const other=h.add('other',{},route('b'));const d=h.dirs.get('root');const raw=stockGroups;const first=d.store.getSnapshot();assert.notEqual(first.groups,raw);assert.equal(first.groups[0].models[0],raw[0].models[0]);assert.equal(first.groups[0].models[1].reasoning.defaultEffort,'high');assert.equal(first.groups[0].models[2].reasoning.defaultEffort,'minimal');assert.equal(raw[0].models[1].reasoning.defaultEffort,'low');assert.equal(first,d.store.getSnapshot());assert.equal(other.store.getSnapshot().groups[0].models[1],raw[0].models[1]);
  const sel={...route('b'),reasoningEffort:first.groups[0].models[1].reasoning.defaultEffort};await h.choose('root',sel);assert.equal(h.calls[0].selection,sel);h.dispose()
})
test('catalog pending/error/stale groups do not affect route or view; loading root also unchanged',async()=>{
  const h=make();const d=h.dirs.get('root');let sel=route('b');for(const status of ['loading','error']){h.catalogState.set({status,value:{groups:stockGroups}});await h.choose('root',sel);assert.equal(h.calls.at(-1).selection,sel);assert.equal(d.store.getSnapshot().groups,stockGroups)}
  h.catalogState.set({status:'ready',value:{groups:[...stockGroups]}});await h.choose('root',sel);assert.equal(h.calls.at(-1).selection,sel);h.catalogState.set({status:'ready',value:{groups:stockGroups}});const loading=h.add('loading',{},route('a'),'loading');await loading.select(sel);assert.equal(h.calls.at(-1).selection,sel);h.dispose()
})
test('concurrent roots, rapid switches with pending route, same pending route keeps native',async()=>{
  const h=make();const a=h.dirs.get('root'), b=h.add('other',{},route('b'));a.store.set({...a.store.getSnapshot(),groups:stockGroups,pending:route('b'),status:'selecting'});const repeat=route('b');await a.select(repeat);assert.equal(h.calls.at(-1).selection,repeat);await a.select(route('a'));assert.equal(h.calls.at(-1).selection.reasoningEffort,'medium');const bSame=route('b');await b.select(bSame);assert.equal(h.calls.at(-1).selection,bSame);h.dispose()
})
test('preexisting directory references, saved preference changes and unload restore descriptor; stale wrapper inert',async()=>{
  const h=make();const directory=h.dirs.get('root');const stale=directory.select;const localGet=directory.store.getSnapshot;let notifications=0;const stop=directory.store.subscribe(()=>notifications++);const view=localGet();h.configure('max');assert.ok(notifications>0);assert.notEqual(localGet(),view);h.configure('');const sel=route('b');await stale.call(directory,sel);assert.equal(h.calls.at(-1).selection,sel);h.configure('medium');h.dispose();assert.equal(h.resolver.directoryFor,h.original);assert.equal(directory.store.getSnapshot().groups,stockGroups);await stale.call(directory,sel);assert.equal(h.calls.at(-1).selection,sel);stop()
})
test('rebinding same id retires previous captured functions, new binding receives independently',async()=>{
  const h=make();const old=h.dirs.get('root');const stale=old.select;const fresh=h.add('root');const sel=route('b');await stale.call(old,sel);assert.equal(h.calls.at(-1).selection,sel);await fresh.select(sel);assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');h.dispose()
})
test('CAS cleanup leaves another owner intact and no partial override after it changes',async()=>{
  const h=make();const d=h.dirs.get('root');const inherited=d.select;const patchedStore=d.store.getSnapshot;const external=async(selection)=>inherited.call(d,selection);d.select=external;const sel=route('b');await d.select(sel);assert.equal(h.calls.at(-1).selection,sel);assert.equal(patchedStore().groups,stockGroups);h.dispose();assert.equal(d.select,external);assert.equal(h.resolver.directoryFor,h.original)
})


test('highest is the last advertised selectable effort, including custom effort above max',async()=>{
  const groups=[group('fake',model('a',levels('low')),model('ultra',levels('off','high','max','ultra')),model('unknown',levels('a','b','c')),model('bad',levels('high','custom','off')))]
  const h=make({groups,desired:'highest-available'});await h.choose('root',route('ultra'));assert.equal(h.calls[0].selection.reasoningEffort,'ultra');await h.choose('root',route('unknown'));assert.equal(h.calls[1].selection.reasoningEffort,'c');const bad=route('bad');await h.choose('root',bad);assert.equal(h.calls.at(-1).selection,bad);h.dispose()
})


test('custom beyond max does not defeat known equal-distance high/max match',async()=>{
  const groups=[group('fake',model('a',levels('low')),model('b',levels('low','high','max','ultra')),model('c',levels('below-off','off','low','high')))]
  const h=make({groups,desired:'xhigh'});await h.choose('root',route('b'));assert.equal(h.calls[0].selection.reasoningEffort,'max');h.configure('minimal');await h.choose('root',route('c'));assert.equal(h.calls[1].selection.reasoningEffort,'low');h.dispose()
})


const SOURCE_ROUTE = Symbol.for('dsh-model-switch.directory.source-route')
test('MS exact current/pending twin alias remains unchanged, later source marker invalidates view cache',async()=>{
  const groups=[group('fake',model('a',levels('low','high')),model('b',levels('low','high'))),group('twin',model('a',levels('low','high'))),group('twin2',model('b',levels('low','high')))]
  const h=make({groups});const d=h.dirs.get('root');d.store.set({...d.store.getSnapshot(),groups,current:route('a','twin'),pending:route('b','twin2')});
  const before=d.store.getSnapshot();assert.equal(before.groups[0].models[0].reasoning.defaultEffort,'high');
  Object.defineProperty(d,SOURCE_ROUTE,{configurable:true,value:s=>s?.provider==='twin'&&s.model==='a'?route('a'):s?.provider==='twin2'&&s.model==='b'?route('b'):undefined});
  const after=d.store.getSnapshot();assert.notEqual(before,after);assert.equal(after.groups[0].models[0].reasoning.defaultEffort,'low');assert.equal(after.groups[0].models[1].reasoning.defaultEffort,'low');const samePending=route('b');await d.select(samePending);assert.equal(h.calls.at(-1).selection,samePending);delete d[SOURCE_ROUTE];assert.equal(d.store.getSnapshot().groups[0].models[0].reasoning.defaultEffort,'high');h.dispose()
})
test('MS marker must be exact for route/model and malformed aliases cannot suppress valid default',async()=>{
  const groups=[group('fake',model('a',levels('low','high')),model('b',levels('low','high'))),group('twin',model('a',levels('low','high')))];const h=make({groups});const d=h.dirs.get('root');d.store.set({...d.store.getSnapshot(),groups,current:route('a','twin')});Object.defineProperty(d,SOURCE_ROUTE,{configurable:true,value:()=>route('b')});assert.equal(d.store.getSnapshot().groups[0].models[1].reasoning.defaultEffort,'high');await d.select(route('b'));assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');h.dispose()
})


test('older MS exact configured twin without trusted alias follows official, ordinary main route unaffected',async()=>{
  const groups=[group('fake',model('a',levels('low','high')),model('b',levels('low','high'))),group('ms-lab',model('a',levels('low','high')))];const h=make({groups,legacyGroups:[{groupId:'lab',mainProvider:'fake',mainModel:'a'}]});const d=h.dirs.get('root');d.store.set({...d.store.getSnapshot(),groups,current:route('a','ms-lab')});const sel=route('b');assert.equal(d.store.getSnapshot().groups,groups);await d.select(sel);assert.equal(h.calls.at(-1).selection,sel);const ordinary=h.add('ordinary',{},route('a'));await ordinary.select(sel);assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');Object.defineProperty(d,SOURCE_ROUTE,{configurable:true,value:s=>s?.provider==='ms-lab'&&s?.model==='a'?route('a'):undefined});await d.select(sel);assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');h.dispose()
})

const DECORATOR=Symbol.for('dsh-model-directory.resolver-decorator.v1')
function installCooperatingResolver(resolver){
  let enabled=true;const previous=Object.getOwnPropertyDescriptor(resolver,'directoryFor');const base=previous?.value??Object.getPrototypeOf(resolver).directoryFor;const wrapped=function (...args){return Reflect.apply(base,this,args)};Object.defineProperty(wrapped,DECORATOR,{value:Object.freeze({key:'directoryFor',previous,isActive:()=>enabled})});Object.defineProperty(resolver,'directoryFor',{value:wrapped,configurable:true,enumerable:false,writable:true});
  return ()=>{enabled=false;if(Object.getOwnPropertyDescriptor(resolver,'directoryFor')?.value!==wrapped)return;let prior=previous;while(prior?.value?.[DECORATOR]?.isActive()===false)prior=prior.value[DECORATOR].previous;if(prior)Object.defineProperty(resolver,'directoryFor',prior);else Reflect.deleteProperty(resolver,'directoryFor')}
}
test('repeated cooperating resolver install/unload in both orders collapses inactive chain without own descriptor residue',async()=>{
  const h=make();h.dispose();for(let i=0;i<12;i++){let removeMs;if(i%2){removeMs=installCooperatingResolver(h.resolver);h.start();removeMs();h.dispose()}else{h.start();removeMs=installCooperatingResolver(h.resolver);h.dispose();removeMs()}assert.equal(Object.getOwnPropertyDescriptor(h.resolver,'directoryFor'),undefined);assert.equal(h.resolver.directoryFor,h.original)}
  h.start();await h.choose('root',route('b'));assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');h.dispose()
})


test('known descending contradictory metadata follows native unless exact requested id exists',async()=>{
  const groups=[group('fake',model('a',levels('low')),model('bad',levels('max','low','high')))];const h=make({groups});const sel=route('bad');await h.choose('root',sel);assert.equal(h.calls.at(-1).selection,sel);h.configure('high');await h.choose('root',sel);assert.equal(h.calls.at(-1).selection.reasoningEffort,'high');h.dispose()
})


test('native select rejection and throw pass through exactly once, no fallback mutation or retry',async()=>{
 const rejection={ok:false,error:{code:'session/writer-held'}};const h=make({nativeResult:()=>rejection});assert.equal(await h.choose('root',route('b')),rejection);assert.equal(h.calls.length,1);assert.equal(h.calls[0].selection.reasoningEffort,'high');h.dispose();const error=new Error('native no writer');const q=make({nativeResult:()=>{throw error}});await assert.rejects(q.choose('root',route('b')),err=>err===error);assert.equal(q.calls.length,1);q.dispose()
})
