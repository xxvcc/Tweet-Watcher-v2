"""Offline signing assessment; actual bridge/transport with synthetic HTTP session."""
import argparse, asyncio, base64, hashlib, importlib.util, json, pathlib, sys
from types import SimpleNamespace
from unittest.mock import patch
PARSER = argparse.ArgumentParser(description=__doc__)
PARSER.add_argument('--repo', type=pathlib.Path, default=pathlib.Path.cwd())
PARSER.add_argument('--sources', type=pathlib.Path, default=pathlib.Path(__file__).parent)
PARSER.add_argument('--output', type=pathlib.Path)
ARGS = PARSER.parse_args()
ROOT = ARGS.repo.resolve()
HERE = ARGS.sources.resolve()
EXPECTED_BASELINE='63f61a518e576ea5c132f1156c03dda0520d76c1'
lock=json.loads((ROOT/'collector/source-lock.json').read_text())
if lock.get('commit') != EXPECTED_BASELINE:
    raise SystemExit('The --repo baseline must pin '+EXPECTED_BASELINE)
EXPECTED_HASHES={
    'release':'2ed120a80257191c0f0bf4cf93aa9cb7691961ffedbd92a449a22ecee53bcc57',
    'candidate':'d1bf497943f9c84d69bc45628d42927e12a97fd45d989bdabc517227294ad879',
}
spec = importlib.util.spec_from_file_location('watcher_bridge', ROOT/'collector/bridge.py')
b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
import twscrape.xclid as old

def module(name):
    source=HERE/f'{name}-xclid.py'
    if hashlib.sha256(source.read_bytes()).hexdigest() != EXPECTED_HASHES[name]:
        raise SystemExit('Unexpected upstream source hash: '+str(source))
    spec = importlib.util.spec_from_file_location('twscrape.assess_'+name, HERE/f'{name}-xclid.py')
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
mods = {'old':old, 'release':module('release'), 'candidate':module('candidate')}
BASE='https://abs.twimg.com/x-web/x-web'
ENTRY=BASE+'/entry.js'
SIGN='x=(a[0], 16);y=(a[1], 16);z=(a[2], 16)'
KEY=base64.b64encode(bytes(range(16))).decode()
SVG='<svg id="loading-x-anim-0"><g><path d=""/><path d="M0 0 0 0 '+ 'C'.join([' '.join(['0']*11)]*16)+'"/></g></svg>'
def html(scripts):
    return '<meta name="twitter-site-verification" content="'+KEY+'">'+SVG+''.join('<script src="'+s+'"></script>' for s in scripts)
class Session:
    def __init__(self,routes): self.routes=routes; self.calls=[]
    async def request(self, method, url, **opts):
        self.calls.append((url,opts))
        value=self.routes.get(url, (404,'not found'))
        status,body = value if isinstance(value,tuple) else (200,value)
        data=body.encode()
        if opts['content_callback'](data)!=len(data): raise RuntimeError('callback rejected')
        return SimpleNamespace(status_code=status,headers={})
    async def close(self): pass
async def exercise(name,routes,scripts=None,budget=None):
    routes={'https://x.com/tesla':html(scripts or [ENTRY]),**routes}
    s=Session(routes); transport=b.SafeTransport('SYNTHETIC_AUTH','SYNTHETIC_CSRF',s)
    bridge=b.Bridge(); bridge.transport=transport
    m=mods[name]
    with patch.multiple(b, load_keys=m.load_keys,get_scripts_list=m.get_scripts_list,INDICES_FILE_RE=m.INDICES_FILE_RE,XClIdGen=m.XClIdGen,XClIdAccountError=m.XClIdAccountError), patch.object(b,'MAX_REQUESTS',budget or 128):
        try:
            signer=await bridge.signing(); result='success'
            signature=signer.calc('GET','/i/api/graphql/synthetic/UserTweets')
            assert isinstance(signature,str) and len(signature)>20
        except b.BridgeError as e: result=e.code
        assert all(opts['headers']=={'accept':'*/*'} for url,opts in s.calls if url.startswith('https://abs.twimg.com/'))
        assert all(url.startswith(('https://abs.twimg.com/','https://x.com/')) for url,_ in s.calls)
        assert all(opts['allow_redirects'] is False and opts['verify'] is True for _,opts in s.calls)
    await bridge.close()
    return {'result':result,'requests':len(s.calls),'urls':[url for url,_ in s.calls]}
async def main():
    cases={
      'legacy_named':({ENTRY:'import("./sign.o-named.js")',BASE+'/sign.o-named.js':SIGN},None),
      'hashed_nested':({ENTRY:'import{a}from"./assets/L1.js";',BASE+'/assets/L1.js':'import("./H4sh.js").then(m=>m.default())',BASE+'/assets/H4sh.js':SIGN},None),
      'tilde_responsive':({'https://abs.twimg.com/responsive-web/client-web/shared~feature.abc.js':'import("./sign.o-named.js")','https://abs.twimg.com/responsive-web/client-web/sign.o-named.js':SIGN},['https://abs.twimg.com/responsive-web/client-web/shared~feature.abc.js']),
      'blocked_dynamic_host':({ENTRY:'import("//attacker.invalid/x-web/Hash.js").then(m=>m.default())'},None),
      'redirect_nested':({ENTRY:'import"./L1.js";',BASE+'/L1.js':(302,'redirect')},None),
      'logged_out':({},[BASE+'/entry-client-logged-out-abc.js']),
    }
    results={}
    for label,(routes,scripts) in cases.items():
        results[label]={name:await exercise(name,routes,scripts) for name in mods}
    results['budget_exhaustion']={name:await exercise(name,cases['hashed_nested'][0],budget=2) for name in mods}
    results['existing_budget_classification']={name:await exercise(name,cases['legacy_named'][0],budget=1) for name in mods}
    # A malformed cyclic/static graph with 32 dynamic candidates per layer. This
    # checks actual GET accounting, rather than assuming MAX_IMPORTED_ASSETS is total.
    dyn=''.join(f'import("./candidate{i}.js").then(m=>m.default());' for i in range(32))
    routes={ENTRY:dyn+'import"./L1.js";',BASE+'/L1.js':dyn+'import"./L2.js";',BASE+'/L2.js':dyn}
    routes.update({BASE+f'/candidate{i}.js':'nothing to sign' for i in range(32)})
    results['repeated_candidates']={name:await exercise(name,routes) for name in ('release','candidate')}
    huge={ENTRY:dyn+'import"./L1.js";',BASE+'/L1.js':dyn+''.join(f'import"./S{i}.js";' for i in range(31))}
    huge.update({BASE+f'/S{i}.js':dyn for i in range(31)})
    huge.update({BASE+f'/candidate{i}.js':'nothing to sign' for i in range(32)})
    results['hard_cap_graph']={'candidate':await exercise('candidate',huge)}
    for label,variants in results.items():
        print(json.dumps({'case':label,'variants':{name:{**res,'urls':len(set(res['urls']))} for name,res in variants.items()}},ensure_ascii=False))
    assert results['legacy_named']['old']['result']=='success'
    assert results['hashed_nested']['old']['result']=='SIGNING_FAILED'
    assert all(results['hashed_nested'][name]['result']=='success' for name in ('release','candidate'))
    assert results['tilde_responsive']['old']['result']=='SIGNING_FAILED'
    assert results['tilde_responsive']['release']['result']=='SIGNING_FAILED'
    assert results['tilde_responsive']['candidate']['result']=='success'
    assert results['blocked_dynamic_host']['candidate']['urls']==['https://x.com/tesla',ENTRY]
    assert all(v['result']=='AUTH_REQUIRED' for v in results['logged_out'].values())
    for name in mods:
        assert results['legacy_named'][name]['result']=='success'
        assert results['legacy_named'][name]['requests']==3
        assert results['existing_budget_classification'][name]['result']=='SIGNING_FAILED'
        assert results['existing_budget_classification'][name]['requests']==1
    for name in ('release','candidate'):
        assert results['hashed_nested'][name]['requests']==5
        assert results['redirect_nested'][name]['result']=='SIGNING_FAILED'
        assert results['redirect_nested'][name]['urls']==['https://x.com/tesla',ENTRY,BASE+'/L1.js']
        assert results['budget_exhaustion'][name]['result']=='SIGNING_FAILED'
        assert results['budget_exhaustion'][name]['requests']==2
        assert results['repeated_candidates'][name]['result']=='SIGNING_FAILED'
        assert results['repeated_candidates'][name]['requests']==100
        assert len(set(results['repeated_candidates'][name]['urls']))==36
    assert results['tilde_responsive']['candidate']['requests']==3
    assert results['blocked_dynamic_host']['candidate']['result']=='SIGNING_FAILED'
    assert results['hard_cap_graph']['candidate']['result']=='SIGNING_FAILED'
    assert results['hard_cap_graph']['candidate']['requests']==128
    output = ARGS.output or HERE/'signing_probe_results.json'
    compact={case:{name:{'result':res['result'],'requests':res['requests'],'uniqueUrls':len(set(res['urls']))} for name,res in variants.items()} for case,variants in results.items()}
    output.write_text(json.dumps({'baselineCommit':EXPECTED_BASELINE,'sourceSha256':EXPECTED_HASHES,'results':compact},indent=2))
asyncio.run(main())
