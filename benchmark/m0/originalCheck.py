import sys, json, re, hashlib, zipfile, unicodedata
from pathlib import Path
from xml.etree import ElementTree as ET
import pdfplumber
from pypdf import PdfReader

root=Path(__file__).resolve().parent.parent/'samples'
def norm(s):
    return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',s).lower())

def refs(path):
    if path.suffix=='.pdf':
        return [norm(p.extract_text() or '') for p in PdfReader(path).pages]
    with zipfile.ZipFile(path) as f:
        doc=ET.fromstring(f.read('word/document.xml'))
    return [norm(''.join(n.text or '' for n in p.iter() if n.tag.endswith('}t'))) for p in doc.iter() if p.tag.endswith('}p')]

def physical(path):
    result=[]
    with pdfplumber.open(path) as doc:
        step=''
        for page in doc.pages[5:16]:
            for idx,cells in enumerate(page.extract_tables()[-1],1):
                pos=[page.page_number,idx]
                first,hazard,assessment,basis,measure,ccp=[(s or '').strip() for s in cells]
                step=first or step
                if not hazard and not first:
                    result[-1]['continuation'].append({'pos':pos,'cells':cells})
                    continue
                result.append(dict(pos=pos,step=step,hazard=hazard,assessment=assessment,basis=basis,measure=measure,ccp=ccp,continuation=[],verified=False))
    return result

out=[]
for s in json.load(sys.stdin):
    d=root/s['id']; path=d/s['original']
    for name,digest in s['sha256'].items():
        if hashlib.sha256((d/name).read_bytes()).hexdigest()!=digest: raise ValueError(name)
    source=d/'converted.docx' if path.suffix=='.doc' else path
    pages=refs(source)
    for item in s['items']:
        raw=item['raw']; row=re.match(r'^R\d+ (\[.*\])$',raw)
        parts=json.loads(row[1]) if row else re.split(r'\||<br>|\n',raw)
        keys=sorted({norm(p) for p in parts if len(norm(p))>=4},key=len,reverse=True)
        matches=[]
        for key in keys:
            hits=[i+1 for i,v in enumerate(pages) if key in v]
            if hits:
                matches.append(dict(key=key,positions=hits))
                if len(hits)==1:break
        item['locator']=matches[-1] if matches else None
    out.append(dict(id=s['id'],original=path.name,sha256=s['sha256'][path.name],channel='CONVERSION' if path!=source else 'ORIGINAL',unit='page' if source.suffix=='.pdf' else 'paragraph',items=s['items'],physical=physical(path) if s['id']=='FSIS01' else []))
sys.stdout.write(json.dumps(out,ensure_ascii=True))
