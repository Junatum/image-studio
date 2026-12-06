// SPDX-License-Identifier: GPL-3.0-or-later
/** Select a verified encoding under the optional byte cap. Encoders need not
 * be monotonic: bounded search returns the highest quality actually tested
 * that fits, not a guarantee of the global optimum. Never download oversize. */
export async function encodeImage(encode,mime,maximum,target=null){
 if(!['image/png','image/jpeg','image/webp','image/avif'].includes(mime)||!Number.isInteger(maximum)||maximum<10||maximum>100)throw new Error('압축 설정이 잘못되었습니다.');
 if(target!==null&&(!Number.isSafeInteger(target)||target<1024||target>40*1024*1024||mime==='image/png'))throw new Error('목표 파일 크기가 잘못되었습니다.');
 const attempt=async quality=>{const blob=await encode(quality/100);if(!blob||blob.type!==mime||!blob.size)throw new Error('이 브라우저에서 선택한 형식을 지원하지 않습니다.');return {blob,quality};};
 const high=await attempt(maximum);if(target===null||high.blob.size<=target)return high;
 let low=10,upper=maximum-1,best=null;
 // Search a bounded number of quality values; actual byte count is decisive.
 while(low<=upper){const middle=Math.floor((low+upper)/2),out=await attempt(middle);if(out.blob.size<=target){best=out;low=middle+1;}else upper=middle-1;}
 if(!best)throw new Error('현재 해상도에서 목표 크기를 만족하는 압축 결과를 찾지 못했습니다. 크기를 줄이거나 목표 용량을 높이세요.');
 return best;
}
