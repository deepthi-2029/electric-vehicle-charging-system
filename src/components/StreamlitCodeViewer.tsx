import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';

import appPyRaw from '../../app.py?raw';
import dataParserPyRaw from '../../data_parser.py?raw';
import deviceClientPyRaw from '../../device_client.py?raw';
import stylesCssRaw from '../../styles.css?raw';
import requirementsTxtRaw from '../../requirements.txt?raw';
import readmeMdRaw from '../../README.md?raw';

interface ProjectFile {
  name: string;
  role: string;
  content: string;
}

const PROJECT_FILES: ProjectFile[] = [
  { name: 'app.py', role: 'Main Streamlit Dashboard UI & Live Polling', content: appPyRaw },
  { name: 'device_client.py', role: 'Private IP Validation & Endpoint Discovery', content: deviceClientPyRaw },
  { name: 'data_parser.py', role: 'Centralized FIELD_ALIASES, HTML/JSON Parser & Demo Mode', content: dataParserPyRaw },
  { name: 'styles.css', role: 'Dark Navy Theme & CSS/SVG Animations', content: stylesCssRaw },
  { name: 'requirements.txt', role: 'Python Package Dependencies', content: requirementsTxtRaw },
  { name: 'README.md', role: 'Installation, Execution & Hardware Setup Guide', content: readmeMdRaw },
];

export const StreamlitCodeViewer: React.FC = () => {
  const [selectedName, setSelectedName] = useState<string>('app.py');
  const [copied, setCopied] = useState(false);

  const activeFile = PROJECT_FILES.find((f) => f.name === selectedName) || PROJECT_FILES[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Python + Streamlit Project Deliverables</h2>
            <p className="text-sm text-slate-400 mt-1">
              Run locally on your laptop while connected to the ESP32 / Wi-Fi module network:{' '}
              <code className="font-mono-tabular text-cyan-300">pip install -r requirements.txt &amp;&amp; streamlit run app.py</code>
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy File'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download {activeFile.name}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        <div className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-3 space-y-1.5 h-fit">
          {PROJECT_FILES.map((file) => {
            const active = file.name === activeFile.name;
            return (
              <button
                key={file.name}
                type="button"
                onClick={() => setSelectedName(file.name)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2 font-mono-tabular text-sm font-semibold">
                  <FileCode2 className="w-4 h-4 shrink-0" />
                  {file.name}
                </div>
                <div className="text-xs text-slate-400 mt-0.5 line-clamp-1">{file.role}</div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-3 rounded-xl bg-[#0F172A] border border-slate-800/80 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80 bg-[#0B1221]">
            <span className="font-mono-tabular text-xs font-semibold text-slate-200">{activeFile.name}</span>
            <span className="text-xs text-slate-400">{activeFile.role}</span>
          </div>
          <pre className="p-4 overflow-x-auto max-h-[600px] text-xs leading-relaxed font-mono-tabular text-slate-300 bg-[#070B14]">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
