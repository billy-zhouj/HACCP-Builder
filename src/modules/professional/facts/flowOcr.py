"""Offline RGB box recognition. No downloads or document files; stdin only."""
import json
import sys
import cv2
import numpy as np
import onnxruntime as ort

if sys.argv[1:] == ['--configure']:
    from pathlib import Path
    import hashlib
    root = Path(__file__).resolve().parents[4]
    model = root / '.venv-c5/rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx'
    digest = hashlib.sha256(model.read_bytes()).hexdigest()
    if digest != '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b':
        sys.exit('Unexpected OCR model')
    versions = [np.__version__, cv2.__version__, ort.__version__]
    if versions != ['2.4.1', '4.13.0', '1.20.1'] or sys.version_info[:2] != (3,12):
        sys.exit('Use Python 3.12 and requirements-c5.txt')
    probe = ort.InferenceSession(str(model), providers=['CPUExecutionProvider'])
    probe.run(None, {probe.get_inputs()[0].name:np.zeros((1,3,48,320),np.float32)})
    config = {'python':sys.executable, 'versions':versions, 'sha256':digest}
    (root/'.venv-c5/runtime.json').write_text(json.dumps(config),encoding='utf8')
    print(json.dumps(config))
    sys.exit(0)

if len(sys.argv)>2 and json.loads(sys.argv[2]) != [np.__version__,cv2.__version__,ort.__version__]:
    sys.exit(42)
meta = json.loads(sys.stdin.buffer.readline(32768))
w, h = meta['width'], meta['height']
assert 0 < w*h <= 6000000 and len(meta['boxes']) <= 64
rgb = np.frombuffer(sys.stdin.buffer.read(w*h*3), np.uint8).reshape(h,w,3)
options = ort.SessionOptions()
options.intra_op_num_threads = 2
session = ort.InferenceSession(sys.argv[1], options, providers=['CPUExecutionProvider'])
chars = [''] + session.get_modelmeta().custom_metadata_map['character'].splitlines() + [' ']

def recognize(crop):
    # Remove padding using the ink bounds. Keep short Chinese labels unwarped.
    ys,xs = np.where(np.max(crop,axis=2)<165)
    if not len(xs): return '',0
    crop = crop[max(0,ys.min()-2):ys.max()+3,max(0,xs.min()-2):xs.max()+3,::-1]
    width = min(640,round(48*crop.shape[1]/crop.shape[0]))
    img = cv2.resize(crop,(max(8,width),48),interpolation=cv2.INTER_CUBIC)
    data = img.astype(np.float32).transpose(2,0,1)/127.5-1
    batch = np.zeros((1,3,48,max(320,width)),np.float32)
    batch[0,:,:,:data.shape[-1]] = data
    prob = session.run(None,{session.get_inputs()[0].name:batch})[0][0]
    ids = prob.argmax(1)
    keep = np.flatnonzero((ids!=0) & (ids!=np.roll(ids,1)))
    if ids[0] and ids[0]==ids[-1]: keep = np.r_[0,keep]
    if not len(keep): return '',0
    return ''.join(chars[ids[i]] for i in keep),round(float(prob[keep,ids[keep]].min()),4)

result=[]
for b in meta['boxes']:
    crop=rgb[b['y']+4:b['bottom']-3,b['x']+4:b['right']-3]
    rows=np.flatnonzero((crop.max(2)<165).sum(1)>=2)
    lines=[recognize(crop[max(0,int(a[0])-2):a[-1]+3]) for a in np.split(rows,np.where(np.diff(rows)>4)[0]+1)[:6] if len(a)>=4]
    result.append({'text':'\n'.join(s for s,_ in lines)[:180],'score':min((q for _,q in lines),default=0)})
print(json.dumps(result))
