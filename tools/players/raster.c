/* Tiny software rasteriser for previews (contact sheets, filmstrips). gcc -O3 -march=native -shared -fPIC -o raster.so raster.c -lm */
#include <math.h>
#include <string.h>
/* v: nv*3 screen x,y (pixels), z (smaller = nearer). col: nv*3 linear light, uv: nv*2, tex: th*tw*4 u8 (or NULL). out: h*w*3 float, zb: h*w float. cull: 1 = drop back faces */
void raster(const float*v,const float*col,const float*uv,const int*tri,int nt,const unsigned char*tex,int tw,int th,float*out,float*zb,int w,int h,int cull,float acut){
  for(int t=0;t<nt;t++){const int*i=tri+t*3;const float*a=v+i[0]*3,*b=v+i[1]*3,*c=v+i[2]*3;
    float ar=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]); if(ar==0||!(ar==ar))continue; if(cull&&ar>0)continue;
    int x0=(int)floorf(fminf(a[0],fminf(b[0],c[0]))),x1=(int)ceilf(fmaxf(a[0],fmaxf(b[0],c[0]))),y0=(int)floorf(fminf(a[1],fminf(b[1],c[1]))),y1=(int)ceilf(fmaxf(a[1],fmaxf(b[1],c[1])));
    if(x0<0)x0=0;if(y0<0)y0=0;if(x1>=w)x1=w-1;if(y1>=h)y1=h-1; float ia=1.f/ar;
    for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){float px=x+.5f,py=y+.5f;
      float w0=((b[0]-px)*(c[1]-py)-(b[1]-py)*(c[0]-px))*ia,w1=((c[0]-px)*(a[1]-py)-(c[1]-py)*(a[0]-px))*ia,w2=1-w0-w1;
      if(w0<-1e-5f||w1<-1e-5f||w2<-1e-5f)continue; float z=w0*a[2]+w1*b[2]+w2*c[2]; int k=y*w+x; if(z>=zb[k])continue;
      float r=1,g=1,bl=1; if(tex){float u=w0*uv[i[0]*2]+w1*uv[i[1]*2]+w2*uv[i[2]*2],vv=w0*uv[i[0]*2+1]+w1*uv[i[1]*2+1]+w2*uv[i[2]*2+1];u-=floorf(u);vv-=floorf(vv);
        int tx=(int)(u*tw),ty=(int)((1-vv)*th);if(tx>=tw)tx=tw-1;if(ty>=th)ty=th-1;if(tx<0)tx=0;if(ty<0)ty=0;const unsigned char*q=tex+(ty*tw+tx)*4; if(q[3]<acut*255)continue; r=q[0]/255.f;g=q[1]/255.f;bl=q[2]/255.f;r*=r;g*=g;bl*=bl;}
      zb[k]=z; float*o=out+k*3; o[0]=r*(w0*col[i[0]*3]+w1*col[i[1]*3]+w2*col[i[2]*3]); o[1]=g*(w0*col[i[0]*3+1]+w1*col[i[1]*3+1]+w2*col[i[2]*3+1]); o[2]=bl*(w0*col[i[0]*3+2]+w1*col[i[1]*3+2]+w2*col[i[2]*3+2]);
    }}
}
