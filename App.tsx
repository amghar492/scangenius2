import React, { useState, useEffect } from 'react';
import { Icons } from './constants';
import { AppStatus, ExtractedPage, ProcessingConfig, AnalysisResult } from './types';
import { Button } from './components/Button';
import { FileUploader } from './components/FileUploader';
import { ProcessingConfigPanel } from './components/ProcessingConfig';
import { Spinner } from './components/Spinner';
import { getDocument, renderPageAsImage } from './services/pdfService';
import { performOCR, analyzeText } from './services/geminiService';
import JSZip from 'jszip';

// Helper for file downloading
const saveAs = (blob: Blob, fileName: string) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export default function App() {
  // State
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [darkMode, setDarkMode] = useState(false);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [extractedPages, setExtractedPages] = useState<ExtractedPage[]>([]);
  const [processingProgress, setProcessingProgress] = useState({ current: 0, total: 0 });
  const [activeTab, setActiveTab] = useState<'editor' | 'images' | 'analysis'>('editor');
  const [editorText, setEditorText] = useState('');
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showConfig, setShowConfig] = useState(false);

  // Toggle Dark Mode
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Load PDF
  const handleFileSelect = async (file: File) => {
    try {
      setStatus(AppStatus.LOADING_PDF);
      setCurrentFile(file);
      const doc = await getDocument(file);
      setPdfDoc(doc);
      setTotalPages(doc.numPages);
      setShowConfig(true);
      setStatus(AppStatus.IDLE);
    } catch (error) {
      console.error(error);
      setStatus(AppStatus.ERROR);
      alert("Failed to load PDF. Please try another file.");
    }
  };

  // Start Processing Loop
  const startProcessing = async (config: ProcessingConfig) => {
    setShowConfig(false);
    setStatus(AppStatus.PROCESSING);
    setExtractedPages([]);
    setEditorText('');
    
    let pagesToProcess: number[] = [];
    if (config.mode === 'SINGLE') {
      pagesToProcess = [config.singlePage];
    } else if (config.mode === 'RANGE') {
      for (let i = config.rangeStart; i <= config.rangeEnd; i++) pagesToProcess.push(i);
    } else {
      for (let i = 1; i <= totalPages; i++) pagesToProcess.push(i);
    }

    setProcessingProgress({ current: 0, total: pagesToProcess.length });

    let fullTextAccumulator = '';

    for (let i = 0; i < pagesToProcess.length; i++) {
      const pageNum = pagesToProcess[i];
      try {
        // 1. Render to Image
        const base64Image = await renderPageAsImage(pdfDoc, pageNum);
        
        // 2. Perform OCR with Gemini
        const text = await performOCR(base64Image);
        
        const newPage: ExtractedPage = {
          pageNumber: pageNum,
          imageUrl: base64Image,
          text: text
        };

        setExtractedPages(prev => [...prev, newPage]);
        
        // Append to editor with a page marker
        const pageText = `\n\n--- Page ${pageNum} ---\n\n${text}`;
        fullTextAccumulator += pageText;
        setEditorText(prev => prev + pageText);

        setProcessingProgress({ current: i + 1, total: pagesToProcess.length });
      } catch (e) {
        console.error(`Error processing page ${pageNum}`, e);
      }
    }

    setStatus(AppStatus.COMPLETED);
  };

  // Analysis Handler
  const handleAnalyze = async () => {
    if (!editorText.trim()) return;
    setIsAnalyzing(true);
    setActiveTab('analysis');
    try {
      const result = await analyzeText(editorText);
      setAnalysis(result);
    } catch (e) {
      console.error(e);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Download Handlers
  const handleDownloadText = () => {
    const blob = new Blob([editorText], { type: 'text/plain;charset=utf-8' });
    saveAs(blob, `${currentFile?.name.split('.')[0]}_extracted.txt`);
  };

  const handleDownloadImages = async () => {
    const zip = new JSZip();
    extractedPages.forEach((page) => {
      const imgData = page.imageUrl.split(',')[1];
      zip.file(`page_${page.pageNumber}.jpg`, imgData, { base64: true });
    });
    const content = await zip.generateAsync({ type: 'blob' });
    saveAs(content, `${currentFile?.name.split('.')[0]}_images.zip`);
  };

  // Reset App
  const handleReset = () => {
    setCurrentFile(null);
    setPdfDoc(null);
    setExtractedPages([]);
    setEditorText('');
    setAnalysis(null);
    setStatus(AppStatus.IDLE);
  };

  // --- Render Views ---

  const renderHeader = () => (
    <header className="fixed top-0 left-0 right-0 z-50 bg-white/90 dark:bg-gray-900/90 backdrop-blur-sm border-b border-gray-200 dark:border-gray-700 h-16 transition-colors">
      <div className="w-full max-w-7xl mx-auto px-4 md:px-6 h-full flex items-center justify-between">
        {/* Logo Area */}
        <div 
          className="flex items-center space-x-3 cursor-pointer group" 
          onClick={() => status === AppStatus.COMPLETED ? null : handleReset()}
        >
          <div className="bg-gradient-to-br from-primary-600 to-primary-500 text-white p-1.5 rounded-lg shadow-sm group-hover:shadow-md transition-all">
             <Icons.FileText className="w-5 h-5" />
          </div>
          <span className="text-xl font-semibold text-gray-800 dark:text-gray-100 tracking-tight">
            ScanGenius
          </span>
        </div>
        
        {/* Right Actions */}
        <div className="flex items-center space-x-2 md:space-x-4">
          {status === AppStatus.COMPLETED && (
            <Button variant="ghost" size="sm" onClick={handleReset} className="hidden md:flex">
              <Icons.RotateCcw className="w-4 h-4 mr-2" /> New Scan
            </Button>
          )}
          <button 
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-all focus:outline-none focus:ring-2 focus:ring-primary-500"
            title="Toggle Theme"
          >
            {darkMode ? <Icons.Sun className="w-5 h-5" /> : <Icons.Moon className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );

  const renderHome = () => (
    <div className="w-full max-w-5xl mx-auto px-4 pt-32 pb-12 flex flex-col items-center text-center animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* Hero Section - Chrome New Tab Style */}
      <div className="mb-12 space-y-6">
        <div className="inline-flex items-center justify-center p-4 bg-blue-50 dark:bg-blue-900/20 rounded-full mb-4 ring-1 ring-blue-100 dark:ring-blue-800">
            <Icons.Sparkles className="w-8 h-8 text-primary-600" />
        </div>
        <h1 className="text-4xl md:text-6xl font-bold text-gray-900 dark:text-white tracking-tight">
          PDF to Text, <span className="text-primary-600">Intelligently.</span>
        </h1>
        <p className="text-lg md:text-xl text-gray-500 dark:text-gray-400 max-w-2xl mx-auto leading-relaxed">
          Extract accurate text, images, and insights from your documents.
          <br className="hidden md:block" />
          Secure, fast, and runs directly in your browser.
        </p>
      </div>

      {/* Upload Area */}
      <div className="w-full max-w-2xl">
        {showConfig ? (
             <ProcessingConfigPanel 
             totalPages={totalPages} 
             onStart={startProcessing} 
             onCancel={() => { setShowConfig(false); setCurrentFile(null); }} 
           />
        ) : (
            <div className="transform transition-all hover:scale-[1.01] duration-200 shadow-xl hover:shadow-2xl rounded-xl">
                <FileUploader onFileSelect={handleFileSelect} />
            </div>
        )}
        
        {status === AppStatus.LOADING_PDF && (
            <div className="mt-8 flex flex-col items-center space-y-3 text-gray-500">
                <Spinner className="w-6 h-6 text-primary-600" />
                <span className="text-sm font-medium animate-pulse">Reading document structure...</span>
            </div>
        )}
      </div>

      {/* Features Grid (Desktop footer-ish) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 mt-24 w-full text-left">
         <div className="p-6 rounded-2xl bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-shadow border border-gray-100 dark:border-gray-700">
            <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center mb-4 text-primary-600">
                <Icons.FileText className="w-5 h-5" />
            </div>
            <h3 className="font-semibold text-lg text-gray-900 dark:text-white mb-2">Smart OCR</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">Recognizes Arabic, English, and French with high accuracy, preserving layout, spacing, and RTL direction.</p>
         </div>
         <div className="p-6 rounded-2xl bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-shadow border border-gray-100 dark:border-gray-700">
            <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center mb-4 text-purple-600">
                <Icons.Sparkles className="w-5 h-5" />
            </div>
            <h3 className="font-semibold text-lg text-gray-900 dark:text-white mb-2">AI Analysis</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">Automatically summarize contents, extract keywords, and identify key topics from your documents.</p>
         </div>
         <div className="p-6 rounded-2xl bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-shadow border border-gray-100 dark:border-gray-700">
            <div className="w-10 h-10 bg-green-100 dark:bg-green-900/30 rounded-lg flex items-center justify-center mb-4 text-green-600">
                <Icons.Image className="w-5 h-5" />
            </div>
            <h3 className="font-semibold text-lg text-gray-900 dark:text-white mb-2">Image Extraction</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">Detects and extracts embedded images and figures from PDF pages in high quality.</p>
         </div>
      </div>
    </div>
  );

  const renderProcessing = () => (
    <div className="flex flex-col items-center justify-center min-h-[80vh] px-4 text-center animate-in fade-in duration-500">
      <div className="w-24 h-24 mb-8 relative">
        <svg className="animate-spin w-full h-full text-gray-200 dark:text-gray-700" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"></circle>
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
            <Icons.Sparkles className="w-10 h-10 text-primary-600 animate-pulse" />
        </div>
        <div 
            className="absolute top-0 left-0 w-full h-full rounded-full border-4 border-primary-600 border-t-transparent animate-spin" 
            style={{ animationDuration: '1.5s' }}
        />
      </div>
      <h3 className="text-3xl font-bold text-gray-900 dark:text-white mb-3">Processing Document</h3>
      <p className="text-lg text-gray-500 dark:text-gray-400 mb-10 max-w-md mx-auto">
        We are extracting text and images from Page <span className="font-bold text-primary-600">{processingProgress.current}</span> of {processingProgress.total}...
      </p>
      
      {/* Live Preview Card */}
      {extractedPages.length > 0 && (
        <div className="w-full max-w-lg bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden transform transition-all">
            <div className="bg-gray-50 dark:bg-gray-900/50 px-4 py-2 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Live Stream</span>
                <div className="flex space-x-1">
                    <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></div>
                </div>
            </div>
            <div className="p-6 text-left">
                <p className="text-sm text-gray-600 dark:text-gray-300 line-clamp-4 font-arabic leading-relaxed opacity-80" dir="auto">
                    {extractedPages[extractedPages.length - 1].text.substring(0, 300)}...
                </p>
            </div>
        </div>
      )}
    </div>
  );

  const renderWorkspace = () => (
    <div className="flex flex-col h-screen pt-16 bg-gray-100 dark:bg-gray-900 overflow-hidden">
        {/* Toolbar */}
        <div className="h-16 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 lg:px-8 flex items-center justify-between shadow-sm shrink-0 z-20">
             {/* Tabs */}
            <div className="flex items-center space-x-1 md:space-x-2">
                {[
                    { id: 'editor', label: 'Text Editor', icon: Icons.FileText },
                    { id: 'images', label: 'Images', icon: Icons.Image, badge: extractedPages.length },
                    { id: 'analysis', label: 'AI Insight', icon: Icons.Sparkles }
                ].map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => { setActiveTab(tab.id as any); if(tab.id === 'analysis' && !analysis) handleAnalyze(); }}
                        className={`
                            group relative px-3 md:px-5 py-2 rounded-lg text-sm font-medium transition-all flex items-center space-x-2.5
                            ${activeTab === tab.id 
                                ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300 ring-1 ring-primary-100 dark:ring-primary-800' 
                                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50'}
                        `}
                    >
                        <tab.icon className={`w-4 h-4 ${activeTab === tab.id ? 'text-primary-600' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        <span className="hidden sm:inline">{tab.label}</span>
                        {tab.badge ? (
                            <span className="ml-1 bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px] px-1.5 py-0.5 rounded-full">
                                {tab.badge}
                            </span>
                        ) : null}
                    </button>
                ))}
            </div>

            {/* Actions */}
            <div className="flex items-center space-x-2 md:space-x-4">
                <span className="hidden lg:block text-xs text-gray-400 mr-2 max-w-[150px] truncate">
                    {currentFile?.name}
                </span>
                <div className="h-5 w-px bg-gray-300 dark:bg-gray-600 hidden lg:block"></div>
                <Button variant="outline" size="sm" onClick={handleDownloadText} className="hidden sm:flex">
                    <Icons.Download className="w-4 h-4 mr-2" /> <span className="hidden md:inline">Export Text</span>
                </Button>
                <Button variant="outline" size="sm" onClick={handleDownloadImages} className="hidden sm:flex">
                    <Icons.Download className="w-4 h-4 mr-2" /> <span className="hidden md:inline">Export Images</span>
                </Button>
                
                {/* Mobile Only Export Dropdown could go here if needed */}
            </div>
        </div>

        {/* Main Content Area - Desktop "Paper" Look */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-gray-100 dark:bg-gray-900 p-0 md:p-6 lg:p-8 scroll-smooth">
            <div className="max-w-5xl mx-auto min-h-full flex flex-col">
                
                {/* Editor View */}
                {activeTab === 'editor' && (
                    <div className="flex-1 flex flex-col animate-in fade-in duration-300">
                        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 min-h-[80vh] md:min-h-full flex flex-col relative overflow-hidden">
                             {/* Fake Toolbar for Editor */}
                             <div className="border-b border-gray-100 dark:border-gray-700 p-3 flex items-center gap-4 bg-gray-50/50 dark:bg-gray-800/50 backdrop-blur-sm sticky top-0 z-10">
                                <div className="flex items-center space-x-1.5 px-2">
                                    <div className="w-3 h-3 rounded-full bg-red-400/80"></div>
                                    <div className="w-3 h-3 rounded-full bg-yellow-400/80"></div>
                                    <div className="w-3 h-3 rounded-full bg-green-400/80"></div>
                                </div>
                                <div className="h-4 w-px bg-gray-300 dark:bg-gray-600"></div>
                                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Plain Text Mode</span>
                             </div>
                             
                             <textarea 
                                className="flex-1 w-full p-6 md:p-12 bg-transparent border-none resize-none focus:ring-0 text-gray-800 dark:text-gray-200 font-serif text-lg leading-relaxed"
                                value={editorText}
                                onChange={(e) => setEditorText(e.target.value)}
                                dir="auto"
                                placeholder="Extracted text will appear here..."
                                spellCheck={false}
                            />
                        </div>
                    </div>
                )}

                {/* Images Grid */}
                {activeTab === 'images' && (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 pb-12 animate-in fade-in duration-300">
                         {extractedPages.map((page) => (
                            <div key={page.pageNumber} className="group bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden hover:shadow-lg transition-all duration-200">
                                <div className="aspect-[3/4] relative bg-gray-50 dark:bg-gray-900/50 p-4 flex items-center justify-center">
                                    <img src={page.imageUrl} alt={`Page ${page.pageNumber}`} className="max-w-full max-h-full object-contain shadow-sm" />
                                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all flex items-end justify-end p-3 opacity-0 group-hover:opacity-100">
                                        <Button size="sm" variant="secondary" className="shadow-lg" onClick={() => {
                                            const link = document.createElement('a');
                                            link.href = page.imageUrl;
                                            link.download = `page_${page.pageNumber}.jpg`;
                                            link.click();
                                        }}>
                                            <Icons.Download className="w-4 h-4" />
                                        </Button>
                                    </div>
                                </div>
                                <div className="py-3 px-4 bg-white dark:bg-gray-800 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center">
                                    <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Page {page.pageNumber}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Analysis View */}
                {activeTab === 'analysis' && (
                    <div className="space-y-6 pb-12 animate-in fade-in duration-500">
                         {!analysis && isAnalyzing && (
                            <div className="flex flex-col items-center justify-center min-h-[50vh] bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700">
                                <Spinner className="w-12 h-12 mb-6" />
                                <p className="text-lg font-medium text-gray-700 dark:text-gray-300">Analyzing document structure...</p>
                                <p className="text-sm text-gray-500 mt-2">Identifying key topics and summaries</p>
                            </div>
                        )}

                        {!analysis && !isAnalyzing && (
                            <div className="flex flex-col items-center justify-center min-h-[50vh] bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-8 text-center">
                                <div className="w-20 h-20 bg-primary-50 dark:bg-primary-900/30 rounded-full flex items-center justify-center mb-8">
                                    <Icons.Sparkles className="w-10 h-10 text-primary-600" />
                                </div>
                                <h3 className="text-2xl font-bold mb-3 text-gray-900 dark:text-white">Deep Document Analysis</h3>
                                <p className="text-gray-500 max-w-md mb-8 leading-relaxed">Use AI to summarize, extract keywords, and identify key topics from your extracted text.</p>
                                <Button onClick={handleAnalyze} size="lg" className="px-8">Start Analysis</Button>
                            </div>
                        )}

                        {analysis && (
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                {/* Summary Column */}
                                <div className="lg:col-span-2 space-y-6">
                                    <div className="bg-white dark:bg-gray-800 rounded-xl p-8 shadow-sm border border-gray-200 dark:border-gray-700">
                                        <div className="flex items-center space-x-3 mb-6">
                                            <div className="p-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                                                <Icons.FileText className="w-5 h-5 text-primary-600" />
                                            </div>
                                            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Executive Summary</h3>
                                        </div>
                                        <p className="text-gray-700 dark:text-gray-300 leading-relaxed text-lg">
                                            {analysis.summary}
                                        </p>
                                    </div>

                                    <div className="bg-white dark:bg-gray-800 rounded-xl p-8 shadow-sm border border-gray-200 dark:border-gray-700">
                                        <div className="flex items-center space-x-3 mb-6">
                                            <div className="p-2 bg-green-50 dark:bg-green-900/20 rounded-lg">
                                                <Icons.Check className="w-5 h-5 text-green-600" />
                                            </div>
                                            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Key Takeaways</h3>
                                        </div>
                                        <ul className="space-y-4">
                                            {analysis.keyPoints.map((point, idx) => (
                                                <li key={idx} className="flex items-start group">
                                                    <span className="flex-shrink-0 w-1.5 h-1.5 rounded-full bg-gray-400 mt-2.5 mr-4 group-hover:bg-primary-500 transition-colors"></span>
                                                    <span className="text-gray-700 dark:text-gray-300 leading-relaxed">{point}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>

                                {/* Sidebar Column */}
                                <div className="space-y-6">
                                    <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">Main Topics</h3>
                                        <div className="flex flex-wrap gap-2">
                                            {analysis.topics.map((topic, idx) => (
                                                <span key={idx} className="px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded-lg text-sm font-medium border border-blue-100 dark:border-blue-800">
                                                    {topic}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                    
                                    <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">Keywords</h3>
                                        <div className="flex flex-wrap gap-2">
                                            {analysis.keywords.map((kw, idx) => (
                                                <span key={idx} className="px-3 py-1.5 bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg text-sm border border-gray-200 dark:border-gray-600">
                                                    {kw}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col font-sans text-gray-900 dark:text-white transition-colors duration-200 bg-gray-50 dark:bg-gray-900">
      {renderHeader()}
      <main className="flex-grow w-full">
        {status === AppStatus.IDLE && renderHome()}
        {(status === AppStatus.PROCESSING || status === AppStatus.LOADING_PDF) && renderProcessing()}
        {status === AppStatus.COMPLETED && renderWorkspace()}
      </main>
    </div>
  );
}