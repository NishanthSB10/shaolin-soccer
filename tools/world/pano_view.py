"""preview a raw panorama: pano_view.py in.raw width out.png range [y0 y1]"""
import sys, numpy as np
from PIL import Image
f,W,o,R=sys.argv[1],int(sys.argv[2]),sys.argv[3],float(sys.argv[4]); a=np.fromfile(f,np.uint8).reshape(W//2,W,3).astype(float)/255; a=a*a*R*.8; a=(a*(2.51*a+.03))/(a*(2.43*a+.59)+.14); a=np.clip(a,0,1)**(1/2.2); y0,y1=[int(float(v)*W/2) for v in sys.argv[5:7]] or (0,W//2); Image.fromarray((a[y0:y1]*255).astype(np.uint8)).save(o)
