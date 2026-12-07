import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({html:false,linkify:false,typographer:false,breaks:true}).disable('image');
export const formatBookText = source => markdown.render(String(source || ''));
