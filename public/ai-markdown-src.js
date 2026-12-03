import MarkdownIt from 'markdown-it';
const parser=new MarkdownIt({html:false,linkify:false,maxNesting:12});
parser.validateLink=value=>{
  try{return ['https:','http:'].includes(new URL(value).protocol);}
  catch{return false;}
};
parser.renderer.rules.link_open=(tokens,index,options,environment,renderer)=>{
  tokens[index].attrSet('target','_blank');
  tokens[index].attrSet('rel','noopener noreferrer');
  return renderer.renderToken(tokens,index,options);
};
parser.renderer.rules.image=(tokens,index)=>parser.utils.escapeHtml(tokens[index].content);
export const renderMarkdown=text=>parser.render(text);
