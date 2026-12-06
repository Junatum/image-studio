// SPDX-License-Identifier: GPL-3.0-or-later
export function backgroundPreviewHint({hasImage,draft}){
 if(!hasImage)return {title:'이미지를 열면 자동 미리보기를 사용할 수 있습니다.',detail:'제거할 색상을 선택하거나 허용 범위를 조절하면 자동으로 결과를 미리 볼 수 있습니다.',tone:'info',cancelHidden:true};
 if(draft?.job?.op==='background'){
  if(draft.state==='pending')return {title:'배경 제거 미리보기를 준비하고 있습니다.',detail:'아직 실제 이미지에는 적용되지 않았습니다.',tone:'progress',cancelHidden:false};
  if(draft.state==='ready')return {title:'실시간 미리보기 중',detail:'현재 화면은 미리보기입니다. “배경 제거 적용”을 눌러야 실제 편집 결과에 반영됩니다.',tone:'ready',cancelHidden:false};
  if(draft.state==='error')return {title:'미리보기를 만들지 못했습니다.',detail:'색상이나 허용 범위를 다시 조절한 뒤 한 번 더 확인해 주세요.',tone:'error',cancelHidden:false};
 }
 return {title:'색상을 선택하면 자동으로 미리보기가 표시됩니다.',detail:'실제 이미지는 “배경 제거 적용”을 눌러야 바뀝니다.',tone:'info',cancelHidden:true};
}
