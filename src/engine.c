/* SPDX-License-Identifier: GPL-3.0-or-later */
#include <stdint.h>
#include <stddef.h>
#define API __attribute__((visibility("default")))
static int clamp(int x,int a,int b){return x<a?a:x>b?b:x;}
static uint8_t byte(int x){return (uint8_t)clamp(x,0,255);}
static void copy4(uint8_t *d,const uint8_t *s){for(int c=0;c<4;c++)d[c]=s[c];}
API int crop(const uint8_t *s,uint8_t *d,int w,int h,int x,int y,int nw,int nh){
 if(x<0||y<0||nw<1||nh<1||nw>w||nh>h||x>w-nw||y>h-nh)return 0;
 for(int j=0;j<nh;j++)for(int i=0;i<nw;i++)copy4(d+4*(j*nw+i),s+4*((j+y)*w+i+x));return 1;
}
API void transform(const uint8_t *s,uint8_t *d,int w,int h,int mode){
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){int k;
 switch(mode){case 0:k=x*h+h-1-y;break;case 1:k=(w-1-x)*h+y;break;case 2:k=y*w+w-1-x;break;default:k=(h-1-y)*w+x;}
 copy4(d+4*k,s+4*(y*w+x));}
}
/* Premultiplied-alpha bilinear resampling prevents dark/colored transparent fringes. */
API void resize(const uint8_t *s,uint8_t *d,int w,int h,int nw,int nh){
 for(int y=0;y<nh;y++)for(int x=0;x<nw;x++){
 float sx=((x+0.5f)*w/nw)-0.5f,sy=((y+0.5f)*h/nh)-0.5f;
 if(sx<0)sx=0;if(sy<0)sy=0;if(sx>w-1)sx=w-1;if(sy>h-1)sy=h-1;
 int x0=(int)sx,y0=(int)sy,x1=clamp(x0+1,0,w-1),y1=clamp(y0+1,0,h-1);
 float fx=sx-x0,fy=sy-y0,weights[4]={(1-fx)*(1-fy),fx*(1-fy),(1-fx)*fy,fx*fy};
 const uint8_t *p[4]={s+4*(y0*w+x0),s+4*(y0*w+x1),s+4*(y1*w+x0),s+4*(y1*w+x1)};
 float a=0,rgb[3]={0,0,0};for(int i=0;i<4;i++){float q=weights[i]*p[i][3];a+=q;for(int c=0;c<3;c++)rgb[c]+=q*p[i][c];}
 uint8_t *o=d+4*(y*nw+x);o[3]=byte((int)(a+0.5f));for(int c=0;c<3;c++)o[c]=o[3]?byte((int)(rgb[c]/a+0.5f)):0;
 }
}
API void adjust(uint8_t *p,int n,int brightness,int contrast,int saturation,int effect){
 float ct=(100+contrast)/100.0f,st=(100+saturation)/100.0f;
 for(int i=0;i<n;i++,p+=4){if(!p[3])continue;int rgb[3];float l=(77*p[0]+150*p[1]+29*p[2])/256.0f;
 for(int c=0;c<3;c++)rgb[c]=byte((int)(((l+(p[c]-l)*st)-128)*ct+128+brightness*2.55f+0.5f));
 if(effect==1){int g=(77*rgb[0]+150*rgb[1]+29*rgb[2])/256;rgb[0]=rgb[1]=rgb[2]=g;}
 if(effect==2){int r=rgb[0],g=rgb[1],b=rgb[2];rgb[0]=byte((393*r+769*g+189*b)/1000);rgb[1]=byte((349*r+686*g+168*b)/1000);rgb[2]=byte((272*r+534*g+131*b)/1000);}
 if(effect==3)for(int c=0;c<3;c++)rgb[c]=255-rgb[c];
 for(int c=0;c<3;c++)p[c]=(uint8_t)rgb[c];}
}
static int distance(const uint8_t *p,int r,int g,int b){int dr=p[0]-r,dg=p[1]-g,db=p[2]-b;return dr*dr+dg*dg+db*db;}
static int candidate(const uint8_t *p,int r,int g,int b,int limit){return !p[3]||distance(p,r,g,b)<=limit;}
static void enqueue(const uint8_t *p,uint8_t *seen,uint32_t *queue,int *tail,int k,int r,int g,int b,int limit){if(!seen[k]&&candidate(p+4*k,r,g,b,limit)){seen[k]=1;queue[(*tail)++]=(uint32_t)k;}}
/* Color-key mask: optional 4-connected border flood, preserving disconnected interior colors. */
API int remove_background(uint8_t *p,int w,int h,int r,int g,int b,int tolerance,int feather,int connected,uint8_t *seen,uint32_t *queue){
 int n=w*h,lo=clamp(tolerance,0,255),hi=clamp(lo+feather,0,255),limit=3*hi*hi,inner=3*lo*lo;
 for(int i=0;i<n;i++)seen[i]=0;
 if(connected){int head=0,tail=0;for(int x=0;x<w;x++){enqueue(p,seen,queue,&tail,x,r,g,b,limit);enqueue(p,seen,queue,&tail,(h-1)*w+x,r,g,b,limit);}for(int y=0;y<h;y++){enqueue(p,seen,queue,&tail,y*w,r,g,b,limit);enqueue(p,seen,queue,&tail,y*w+w-1,r,g,b,limit);}
 while(head<tail){int k=(int)queue[head++],x=k%w,y=k/w;if(x)enqueue(p,seen,queue,&tail,k-1,r,g,b,limit);if(x+1<w)enqueue(p,seen,queue,&tail,k+1,r,g,b,limit);if(y)enqueue(p,seen,queue,&tail,k-w,r,g,b,limit);if(y+1<h)enqueue(p,seen,queue,&tail,k+w,r,g,b,limit);}}
 else for(int i=0;i<n;i++)seen[i]=(uint8_t)candidate(p+4*i,r,g,b,limit);
 int changed=0;for(int i=0;i<n;i++)if(seen[i]){uint8_t *q=p+4*i;if(!q[3])continue;int ds=distance(q,r,g,b),a=ds<=inner||limit==inner?0:(int)q[3]*(ds-inner)/(limit-inner);if(a!=q[3])changed++;q[3]=byte(a);if(!a)q[0]=q[1]=q[2]=0;}return changed;
}
API void brush(uint8_t *p,int w,int h,int x0,int y0,int x1,int y1,int radius,int strength){
 int minx=clamp((x0<x1?x0:x1)-radius,0,w-1),maxx=clamp((x0>x1?x0:x1)+radius,0,w-1),miny=clamp((y0<y1?y0:y1)-radius,0,h-1),maxy=clamp((y0>y1?y0:y1)+radius,0,h-1);
 float dx=x1-x0,dy=y1-y0,len=dx*dx+dy*dy;for(int y=miny;y<=maxy;y++)for(int x=minx;x<=maxx;x++){float t=len?((x-x0)*dx+(y-y0)*dy)/len:0;if(t<0)t=0;if(t>1)t=1;float ex=x-x0-t*dx,ey=y-y0-t*dy;if(ex*ex+ey*ey<=radius*radius){uint8_t *q=p+4*(y*w+x);q[3]=(uint8_t)(q[3]*(100-strength)/100);if(!q[3])q[0]=q[1]=q[2]=0;}}
}
API void pixelate(const uint8_t *s,uint8_t *d,int w,int h,int block){
 for(int y=0;y<h;y+=block)for(int x=0;x<w;x+=block){int xe=clamp(x+block,0,w),ye=clamp(y+block,0,h),n=(xe-x)*(ye-y);uint32_t a=0,rgb[3]={0,0,0};for(int j=y;j<ye;j++)for(int i=x;i<xe;i++){const uint8_t *q=s+4*(j*w+i);a+=q[3];for(int c=0;c<3;c++)rgb[c]+=(uint32_t)q[c]*q[3];}for(int j=y;j<ye;j++)for(int i=x;i<xe;i++){uint8_t *q=d+4*(j*w+i);q[3]=(uint8_t)(a/n);for(int c=0;c<3;c++)q[c]=a?(uint8_t)(rgb[c]/a):0;}}
}
API void filter(const uint8_t *s,uint8_t *d,int w,int h,int mode){
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){const uint8_t *q=s+4*(y*w+x);uint8_t *o=d+4*(y*w+x);if(mode==0){int a=0,rgb[3]={0,0,0};for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){const uint8_t *p=s+4*(clamp(y+j,0,h-1)*w+clamp(x+i,0,w-1));a+=p[3];for(int c=0;c<3;c++)rgb[c]+=p[c]*p[3];}o[3]=(uint8_t)(a/9);for(int c=0;c<3;c++)o[c]=a?(uint8_t)(rgb[c]/a):0;}else{o[3]=q[3];for(int c=0;c<3;c++){int v=5*q[c];for(int k=0;k<4;k++){int i=k==0?-1:k==1?1:0,j=k==2?-1:k==3?1:0;const uint8_t *p=s+4*(clamp(y+j,0,h-1)*w+clamp(x+i,0,w-1));v-=p[3]?p[c]:q[c];}o[c]=q[3]?byte(v):0;}}}
}
API void flatten(uint8_t *p,int n,int r,int g,int b){for(int i=0;i<n;i++,p+=4){int a=p[3];p[0]=(uint8_t)((p[0]*a+r*(255-a)+127)/255);p[1]=(uint8_t)((p[1]*a+g*(255-a)+127)/255);p[2]=(uint8_t)((p[2]*a+b*(255-a)+127)/255);p[3]=255;}}

/* Separable resampling: exact pixel coverage when shrinking, Catmull-Rom
 * when enlarging. Work on premultiplied color to avoid transparent fringes.
 * The caller chooses the smaller intermediate and supplies its storage. */
static float cubic_weight(float t){
 if(t<0)t=-t;
 if(t<1)return (1.5f*t-2.5f)*t*t+1;
 if(t<2)return ((-0.5f*t+2.5f)*t-4)*t+2;
 return 0;
}
static void resample_axis(const uint8_t *s,uint8_t *d,int w,int h,int target,int vertical){
 int count=vertical?h:w,lines=vertical?w:h;
 for(int line=0;line<lines;line++)for(int k=0;k<target;k++){
  float a=0,rgb[3]={0,0,0},total=0;
  float lo=(float)k*count/target,hi=(float)(k+1)*count/target;
  float center=((k+0.5f)*count/target)-0.5f;
  int base=(int)center;if(center<base)base--;
  int first=target<count?(int)lo:base-1;
  int last=target<count?clamp((int)hi,0,count-1):base+2;
  for(int j=first;j<=last;j++){
   float weight;
   if(target<count){float l=lo>j?lo:j,r=hi<j+1?hi:j+1;weight=r-l;if(weight<=0)continue;}
   else weight=cubic_weight(center-j);
   int pos=clamp(j,0,count-1);
   const uint8_t *p=s+4*(vertical?pos*w+line:line*w+pos);
   float q=weight*p[3];total+=weight;a+=q;
   for(int c=0;c<3;c++)rgb[c]+=q*p[c];
  }
  uint8_t *o=d+4*(vertical?k*w+line:line*target+k);
  o[3]=total>0?byte((int)(a/total+0.5f)):0;
  for(int c=0;c<3;c++){float v=o[3]&&a>0?rgb[c]/a:0;o[c]=v<=0?0:v>=255?255:(uint8_t)(v+0.5f);}
 }
}
API void resize_quality(const uint8_t *s,uint8_t *d,uint8_t *tmp,int w,int h,int nw,int nh){
 if(w==nw&&h==nh){for(int i=0;i<w*h;i++)copy4(d+4*i,s+4*i);return;}
 if(w==nw){resample_axis(s,d,w,h,nh,1);return;}
 if(h==nh){resample_axis(s,d,w,h,nw,0);return;}
 if(nw*h<=w*nh){resample_axis(s,tmp,w,h,nw,0);resample_axis(tmp,d,nw,h,nh,1);}
 else{resample_axis(s,tmp,w,h,nh,1);resample_axis(tmp,d,w,nh,nw,0);}
}

/* Local filters: fixed 5x5 binomial Gaussian, Sobel and 11x11 adaptive
 * mean threshold. Replicate borders, preserve alpha for grayscale filters.
 * Gaussian works on premultiplied color to avoid transparent fringes. */
static int gray_at(const uint8_t *s,int w,int h,int x,int y){
 const uint8_t *p=s+4*(clamp(y,0,h-1)*w+clamp(x,0,w-1));
 return p[3]?(77*p[0]+150*p[1]+29*p[2]+128)/256:0;
}
API void advanced_filter(const uint8_t *s,uint8_t *d,int w,int h,int mode,uint32_t *columns){
 const int weights[5]={1,4,6,4,1};
 if(mode==2){
  for(int x=0;x<w;x++){columns[x]=0;for(int j=-5;j<=5;j++)columns[x]+=(uint32_t)gray_at(s,w,h,x,j);}
  for(int y=0;y<h;y++){
   int sum=0;for(int i=-5;i<=5;i++)sum+=(int)columns[clamp(i,0,w-1)];
   for(int x=0;x<w;x++){
    int k=4*(y*w+x);uint8_t a=s[k+3],v=(a&&121*(gray_at(s,w,h,x,y)+2)>sum)?255:0;
    d[k]=d[k+1]=d[k+2]=v;d[k+3]=a;
    sum+=(int)columns[clamp(x+6,0,w-1)]-(int)columns[clamp(x-5,0,w-1)];
   }
   for(int x=0;x<w;x++)columns[x]=(uint32_t)((int)columns[x]+gray_at(s,w,h,x,y+6)-gray_at(s,w,h,x,y-5));
  }
  return;
 }
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
  int k=4*(y*w+x);uint8_t *o=d+k;
  if(mode==0){
   int alpha=0,rgb[3]={0,0,0};
   for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    const uint8_t *p=s+4*(clamp(y+j,0,h-1)*w+clamp(x+i,0,w-1));
    int q=weights[i+2]*weights[j+2]*p[3];alpha+=q;
    for(int c=0;c<3;c++)rgb[c]+=q*p[c];
   }
   o[3]=(uint8_t)((alpha+128)/256);for(int c=0;c<3;c++)o[c]=o[3]?(uint8_t)((rgb[c]+alpha/2)/alpha):0;
  }else{
   int gx=0,gy=0;
   for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    int v=gray_at(s,w,h,x+i,y+j);gx+=i*(j==0?2:1)*v;gy+=j*(i==0?2:1)*v;
   }
   int strength=(gx<0?-gx:gx)+(gy<0?-gy:gy);o[3]=s[k+3];o[0]=o[1]=o[2]=o[3]?byte(strength/4):0;
  }
 }
}
