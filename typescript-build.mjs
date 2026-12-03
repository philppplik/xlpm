import ts from 'typescript';
import {privateProjectPath} from './public/project-paths.js';

// Translate source only. No user code or project configuration is evaluated.
export function buildTypeScript(files) {
  const publicFiles=files.filter(file=>!privateProjectPath(file.path));
  const names = new Set(publicFiles.map(file => file.path.toLowerCase()));
  const output = publicFiles.filter(file => !/\.(?:tsx?|pyw?)$/i.test(file.path));
  for (const file of publicFiles) {
    if (!/\.tsx?$/i.test(file.path)) continue;
    if (/\.d\.ts$/i.test(file.path) || file.blobId) continue;
    const path = file.path.replace(/\.tsx?$/i, '.js');
    if (names.has(path.toLowerCase())) throw Error(`TypeScript-Ausgabe ${path} kollidiert mit einer vorhandenen Datei.`);
    const result = ts.transpileModule(file.content, {
      fileName: file.path,
      reportDiagnostics: true,
      compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, sourceMap: false, inlineSourceMap: false}
    });
    const error = result.diagnostics?.find(item => item.category === ts.DiagnosticCategory.Error);
    if (error) throw Error(`TypeScript in ${file.path}: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`);
    names.add(path.toLowerCase());
    output.push({path, content: result.outputText});
  }
  return output;
}
