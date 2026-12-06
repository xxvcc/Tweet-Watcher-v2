import asyncio, importlib.util, json, pathlib, sys, time
spec=importlib.util.spec_from_file_location('assessed_bridge',pathlib.Path(sys.argv[1]))
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
class Signer:
 def __init__(self):self.calls=[]
 def calc(self,method,path):self.calls.append((method,path));return 'synthetic-signature'
class Transport:
 def __init__(self,*args,**kwargs):self.calls=[]
 async def get(self,url,*,params=None,transaction=None):
  assert b.validate_url(url) is True
  self.calls.append({'url':url,'params':{k:json.loads(v) for k,v in params.items()},'transaction':transaction})
  meta=b.rate_metadata(url,{'x-rate-limit-remaining':'0','x-rate-limit-reset':str(int(time.time())+60)})
  return b.SafeResponse(200,b'{"data":{"rest_id":9007199254740993},"errors":[{"code":88}]}',meta)
 async def aclose(self):pass
async def main():
 bridge=b.Bridge(Transport);await bridge.handle({'op':'init','authToken':'SYNTHETIC_AUTH','ct0':'SYNTHETIC_CSRF'})
 signer=Signer();bridge.signer=signer
 requests=[{'op':'user','username':'synthetic'}, {'op':'timeline','userId':'9007199254740993','count':17,'cursor':'cursor-A'}, {'op':'replies','userId':'9007199254740993','count':17,'cursor':'cursor-A'}, {'op':'list','listId':'9007199254740995','count':17,'cursor':'cursor-A'}, {'op':'search','query':'synthetic','count':17,'cursor':'cursor-A'}, {'op':'detail','tweetId':'9007199254740997','count':17,'cursor':'cursor-A'}, {'op':'thread','tweetId':'9007199254740997','count':17,'cursor':'cursor-A'}, {'op':'list_members','listId':'9007199254740995','count':17,'cursor':'cursor-A'}]
 result=[]
 for request in requests:
  response=await bridge.handle(request);call=bridge.transport.calls[-1];op=call['url'].rsplit('/',1)[-1]
  assert signer.calls[-1]==('GET',call['url'].removeprefix('https://x.com'))
  assert response['rateLimit']['operation']==op and response['rateLimit']['remaining']==0
  assert response['responseError']=='RATE_LIMITED' and response['data']['errors'][0]['code']==88
  assert response['data']['data']['rest_id']=='9007199254740993'
  variables=call['params']['variables']
  assert all(isinstance(v,str) for k,v in variables.items() if k in ('userId','listId','focalTweetId'))
  if request['op'] in ('detail','thread'):assert 'count' not in variables
  elif request['op']!='user':assert variables['count']==17
  if request['op']=='search':assert variables['product']=='Latest'
  result.append({'requestOp':request['op'],'graphqlOp':op,'path':call['url'].removeprefix('https://x.com'),'params':call['params'],'signedPathMatches':True,'rateOperationMatches':True,'partialErrorDataPreserved':True,'stringIdsPreserved':True})
 await bridge.close()
 print(json.dumps(result,indent=2))
asyncio.run(main())
