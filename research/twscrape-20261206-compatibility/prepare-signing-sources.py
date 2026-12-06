"""Fetch two pinned PUBLIC source files for the offline signing probe. No X access."""
import argparse, hashlib, json, pathlib, urllib.request
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--destination',type=pathlib.Path,default=pathlib.Path(__file__).parent)
a=p.parse_args();a.destination.mkdir(parents=True,exist_ok=True)
sources={'release':'840a475944e19d3bfccff1d4a5ec0e3a723b0c61','candidate':'725ff165efde87cde63010739c5fe281663a50ed'}
hashes={'release':'2ed120a80257191c0f0bf4cf93aa9cb7691961ffedbd92a449a22ecee53bcc57','candidate':'d1bf497943f9c84d69bc45628d42927e12a97fd45d989bdabc517227294ad879'}
for name,sha in sources.items():
 url=f'https://raw.githubusercontent.com/vladkens/twscrape/{sha}/twscrape/xclid.py'
 with urllib.request.urlopen(url,timeout=25) as response: data=response.read()
 if hashlib.sha256(data).hexdigest()!=hashes[name]: raise SystemExit('Source hash mismatch: '+name)
 dest=a.destination/f'{name}-xclid.py';dest.write_bytes(data)
 print(json.dumps({'commit':sha,'url':url,'file':str(dest),'sha256':hashlib.sha256(data).hexdigest()}))
