// SPDX-License-Identifier: GPL-3.0-or-later
// Leave native text history, IME, and modal keyboard handling to the browser.
export function shortcutCommand(event,{modal=false}={}){
 if(modal||event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||!!event.ctrlKey===!!event.metaKey)return null;
 const key=event.key?.toLowerCase();
 if(key==='o'&&!event.shiftKey)return 'open';
 if(key==='s')return event.shiftKey?'project-save':'export';
 const editable=event.target?.isContentEditable||event.target?.closest?.('input, textarea, select, [role="textbox"]');
 if(editable)return null;
 if(key==='z')return event.shiftKey?'redo':'undo';
 if(key==='y'&&!event.shiftKey&&event.ctrlKey)return 'redo';
 return null;
}

// Reuse existing controls and their disabled state; never bypass editing guards.
export function handleShortcut(event,{modal=false,blocked=false,fileWorkspace=false,control}){
 const command=shortcutCommand(event,{modal});
 if(!command)return false;
 event.preventDefault();
 if(event.repeat||blocked||(fileWorkspace&&command!=='open'))return true;
 const button=control(command);
 if(button&&!button.disabled)button.click();
 return true;
}
