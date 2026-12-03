import {EditorState,Compartment} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightActiveLineGutter} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands';
import {defaultHighlightStyle,syntaxHighlighting} from '@codemirror/language';
import {html} from '@codemirror/lang-html';
import {css} from '@codemirror/lang-css';
import {javascript} from '@codemirror/lang-javascript';
import {json} from '@codemirror/lang-json';
const language=new Compartment();
const mode=path=>/\.html?$/i.test(path)?html():/\.css$/i.test(path)?css():/\.(mjs|cjs|js|jsx|ts|tsx)$/i.test(path)?javascript({typescript:/\.tsx?$/i.test(path),jsx:/\.[jt]sx$/i.test(path)}):/\.json$/i.test(path)?json():[];
export function createEditor(parent,onChange) {
  let silent=false;
  const theme=EditorView.theme({'&':{height:'100%',backgroundColor:'#111512',color:'#e7eee4',fontSize:'14px'},'.cm-scroller':{fontFamily:'Consolas, monospace',lineHeight:'1.6',overflow:'auto'},'.cm-gutters':{backgroundColor:'#171d19',color:'#718174',border:'none'},'.cm-activeLine':{backgroundColor:'#273228'},'.cm-activeLineGutter':{backgroundColor:'#273228'},'.cm-cursor':{borderLeftColor:'#b3f56d'}},{dark:true});
  const view=new EditorView({parent,state:EditorState.create({doc:'',extensions:[lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),history(),keymap.of([...defaultKeymap,...historyKeymap,indentWithTab]),syntaxHighlighting(defaultHighlightStyle,{fallback:true}),language.of([]),theme,EditorView.lineWrapping,EditorView.updateListener.of(update=>{if(update.docChanged&&!silent)onChange(update.state.doc.toString())})]})});
  return {set(value,path){silent=true;try{view.dispatch({changes:{from:0,to:view.state.doc.length,insert:value},effects:language.reconfigure(mode(path||''))})}finally{silent=false}},focus(){view.focus()}};
}
