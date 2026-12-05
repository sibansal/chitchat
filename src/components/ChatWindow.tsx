import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { chatsApi } from '../api/client';
import type { ChatContext, ChatMessage, ChatMode, ChatSummary, Persona } from '../types';
import { ContextBinderDrawer } from './ContextBinderDrawer';
import { InteractiveImageLoader } from './InteractiveImageLoader';

interface ChatWindowProps {
  chatId: string;
  onChatUpdated: (updated: Partial<ChatSummary>) => void;
  onQuotaUpdated: (tokensUsed: number, imageCreditsUsed?: number) => void;
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  chatId,
  onChatUpdated,
  onQuotaUpdated,
}) => {
  const [chat, setChat] = useState<ChatSummary | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [context, setContext] = useState<ChatContext>({
    scenario: '',
    pinned_facts: [],
    reference_notes: '',
    updated_at: '',
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [composerMode, setComposerMode] = useState<'chat' | 'image'>('chat');
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [generatingImagePrompt, setGeneratingImagePrompt] = useState<string | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    chatsApi
      .get(chatId)
      .then((res) => {
        if (!active) return;
        setChat(res.chat);
        setPersona(res.persona);
        setContext(res.context);
        setMessages(res.messages);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load chat.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chatId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, generatingImagePrompt]);

  async function toggleChatMode(nextMode: ChatMode) {
    if (!chat || chat.mode === nextMode) return;
    try {
      const res = await chatsApi.update(chat.id, { mode: nextMode });
      setChat((prev) => (prev ? { ...prev, mode: res.chat.mode } : prev));
      onChatUpdated({ id: chat.id, mode: res.chat.mode });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch chat mode.');
    }
  }

  async function handleImageGeneration(promptText: string) {
    if (!chat || generatingImagePrompt) return;
    setError(null);
    setGeneratingImagePrompt(promptText);
    try {
      const res = await chatsApi.generateImage(chat.id, promptText);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      onChatUpdated({ id: chat.id, last_message: res.assistantMessage.content });
      if (!res.blocked && res.creditsUsed !== undefined) {
        onQuotaUpdated(-1, res.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setGeneratingImagePrompt(null);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !chat || streamingText !== null || generatingImagePrompt !== null) return;

    setInput('');
    setError(null);

    if (composerMode === 'image' || trimmed.toLowerCase().startsWith('/imagine ')) {
      const imgPrompt = trimmed.toLowerCase().startsWith('/imagine ')
        ? trimmed.slice(9).trim()
        : trimmed;
      if (!imgPrompt) return;
      setComposerMode('chat');
      await handleImageGeneration(imgPrompt);
      return;
    }

    const tempUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      chat_id: chat.id,
      role: 'user',
      content: trimmed,
      image_data_url: null,
      image_prompt: null,
      guardrail_triggered: 'none',
      prompt_tokens: 0,
      completion_tokens: 0,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setStreamingText('');

    let accumulated = '';
    await chatsApi.streamMessage(chat.id, trimmed, {
      onDelta(delta) {
        accumulated += delta;
        setStreamingText(accumulated);
      },
      onDone(doneData) {
        setStreamingText(null);
        setMessages((prev) => [...prev, doneData.assistantMessage]);
        onChatUpdated({ id: chat.id, last_message: doneData.assistantMessage.content });
        onQuotaUpdated(doneData.tokensUsed);
      },
      onError(errMsg) {
        setStreamingText(null);
        setError(errMsg);
      },
    });
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
        Loading conversation...
      </div>
    );
  }

  if (!chat || !persona) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-rose-400">
        {error || 'Chat thread not found.'}
      </div>
    );
  }

  const contextCount =
    (context.scenario.trim() ? 1 : 0) +
    context.pinned_facts.length +
    (context.reference_notes.trim() ? 1 : 0);

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-950 relative">
      <header className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/70 backdrop-blur flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shadow"
            style={{ backgroundColor: `${persona.accent_color}22`, border: `1px solid ${persona.accent_color}55` }}
          >
            {persona.avatar_emoji}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-white">{persona.name}</h2>
              <span className="text-[11px] text-slate-400">• {persona.tagline}</span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-2">
              {streamingText !== null ? (
                <span className="text-indigo-400 animate-pulse">typing a reply...</span>
              ) : generatingImagePrompt ? (
                <span className="text-fuchsia-400 animate-pulse">painting image...</span>
              ) : (
                <span>Online • Human-style conversation</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex p-0.5 rounded-xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => toggleChatMode('censored')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                chat.mode === 'censored'
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Censored
            </button>
            <button
              type="button"
              onClick={() => toggleChatMode('private')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                chat.mode === 'private'
                  ? 'bg-fuchsia-600/20 text-fuchsia-300 border border-fuchsia-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Private Chat
            </button>
          </div>

          <button
            type="button"
            onClick={() => setContextOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
            Bind Context
            {contextCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold">
                {contextCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
        {contextCount > 0 && (
          <div className="max-w-3xl mx-auto px-3.5 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200 flex items-center justify-between gap-2">
            <span className="truncate">
              <strong className="font-semibold">Bound Context Active:</strong>{' '}
              {context.scenario || `${context.pinned_facts.length} pinned facts`}
            </span>
            <button
              type="button"
              onClick={() => setContextOpen(true)}
              className="text-[11px] text-indigo-300 hover:underline shrink-0"
            >
              Edit
            </button>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && (
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 mt-1"
                  style={{ backgroundColor: `${persona.accent_color}22` }}
                >
                  {persona.avatar_emoji}
                </div>
              )}

              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow ${
                  isUser
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : 'bg-slate-900 border border-slate-800 text-slate-100 rounded-bl-sm'
                }`}
              >
                {msg.guardrail_triggered === 'playful_deflect' && (
                  <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300">
                    <Sparkles className="w-3 h-3" />
                    Playful Guardrail (Censored Mode)
                  </div>
                )}
                {msg.guardrail_triggered === 'hard_block' && (
                  <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[10px] font-semibold text-rose-300">
                    <ShieldAlert className="w-3 h-3" />
                    Safety Floor Guardrail
                  </div>
                )}

                <div className="whitespace-pre-wrap">{msg.content}</div>

                {msg.image_data_url && (
                  <div className="mt-3 rounded-xl overflow-hidden border border-slate-700 bg-slate-950">
                    <img
                      src={msg.image_data_url}
                      alt={msg.image_prompt || 'Generated visual'}
                      className="w-full max-w-md object-cover"
                    />
                    {msg.image_prompt && (
                      <div className="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-800">
                        Draw Things Prompt: {msg.image_prompt}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {streamingText !== null && (
          <div className="max-w-3xl mx-auto flex gap-3 justify-start">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 mt-1"
              style={{ backgroundColor: `${persona.accent_color}22` }}
            >
              {persona.avatar_emoji}
            </div>
            <div className="max-w-[82%] rounded-2xl rounded-bl-sm px-4 py-3 text-sm leading-relaxed bg-slate-900 border border-slate-800 text-slate-100">
              {streamingText ? (
                <div className="whitespace-pre-wrap">{streamingText}</div>
              ) : (
                <div className="flex items-center gap-1.5 py-1">
                  <span className="w-2 h-2 rounded-full bg-slate-400 animate-bounce" />
                  <span className="w-2 h-2 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-2 h-2 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                </div>
              )}
            </div>
          </div>
        )}

        {generatingImagePrompt && (
          <div className="max-w-3xl mx-auto flex gap-3 justify-start">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 mt-1"
              style={{ backgroundColor: `${persona.accent_color}22` }}
            >
              {persona.avatar_emoji}
            </div>
            <InteractiveImageLoader prompt={generatingImagePrompt} />
          </div>
        )}

        {error && (
          <div className="max-w-3xl mx-auto px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="p-4 border-t border-slate-800 bg-slate-900/70 backdrop-blur"
      >
        <div className="max-w-3xl mx-auto flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setComposerMode('chat')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                composerMode === 'chat'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Chat (LM Studio)
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('image')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                composerMode === 'image'
                  ? 'bg-fuchsia-600/20 text-fuchsia-300 border border-fuchsia-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Create Image (Draw Things)
            </button>
            <span className="text-[11px] text-slate-500 ml-auto hidden sm:inline">
              Tip: Type <code className="text-slate-400">/imagine sunset cafe</code> anytime
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                composerMode === 'image'
                  ? 'Describe the image for Draw Things...'
                  : `Message ${persona.name}...`
              }
              className="flex-1 px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || streamingText !== null || generatingImagePrompt !== null}
              className={`px-4 py-3 rounded-xl font-semibold text-sm text-white inline-flex items-center gap-1.5 transition disabled:opacity-50 ${
                composerMode === 'image'
                  ? 'bg-gradient-to-r from-fuchsia-600 to-amber-600 hover:opacity-90'
                  : 'bg-indigo-600 hover:bg-indigo-500'
              }`}
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{composerMode === 'image' ? 'Create' : 'Send'}</span>
            </button>
          </div>
        </div>
      </form>

      {contextOpen && (
        <ContextBinderDrawer
          chatId={chat.id}
          initialContext={context}
          onClose={() => setContextOpen(false)}
          onSaved={(next) => setContext(next)}
        />
      )}
    </div>
  );
};
