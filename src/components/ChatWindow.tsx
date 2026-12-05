import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Image as ImageIcon,
  Lock,
  Menu,
  MessageCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { chatsApi } from '../api/client';
import type {
  ChatContext,
  ChatMessage,
  ChatMode,
  ChatSummary,
  Persona,
  SafeApiConfig,
} from '../types';
import { ContextBinderDrawer } from './ContextBinderDrawer';
import { ImageLoadingCard } from './ImageLoadingCard';
import { PersonaAvatar } from './PersonaAvatar';

interface ChatWindowProps {
  chatId: string;
  onOpenMobileMenu: () => void;
  onChatUpdated: (updated: Partial<ChatSummary>) => void;
  onQuotaUpdated: (tokensUsed: number, imageCreditsUsed?: number) => void;
}

const SIZE_OPTIONS = ['512x512', '768x768', '1024x1024', '768x1024', '1024x576'];

export const ChatWindow: React.FC<ChatWindowProps> = ({
  chatId,
  onOpenMobileMenu,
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

  const [chatConfigs, setChatConfigs] = useState<SafeApiConfig[]>([]);
  const [imageConfigs, setImageConfigs] = useState<SafeApiConfig[]>([]);
  const [selectedChatConfigId, setSelectedChatConfigId] = useState<string>('');
  const [selectedImageConfigId, setSelectedImageConfigId] = useState<string>('');
  const [imageSize, setImageSize] = useState<string>('default');
  const [sendPersonaInImage, setSendPersonaInImage] = useState<boolean>(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatsApi
      .listConfigs()
      .then((res) => {
        const chatsList = res.configs.filter((c) => c.kind === 'chat');
        const imgsList = res.configs.filter((c) => c.kind === 'image');
        setChatConfigs(chatsList);
        setImageConfigs(imgsList);

        const activeChat = chatsList.find((c) => c.is_active) ?? chatsList[0];
        if (activeChat) setSelectedChatConfigId(activeChat.id);

        const activeImg = imgsList.find((c) => c.is_active) ?? imgsList[0];
        if (activeImg) {
          setSelectedImageConfigId(activeImg.id);
          setSendPersonaInImage(activeImg.include_persona);
        }
      })
      .catch(() => {});
  }, []);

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

  function handleSelectImageConfig(id: string) {
    setSelectedImageConfigId(id);
    const found = imageConfigs.find((c) => c.id === id);
    if (found) {
      setSendPersonaInImage(found.include_persona);
    }
  }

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

    let width: number | undefined;
    let height: number | undefined;
    if (imageSize !== 'default' && imageSize.includes('x')) {
      const [w, h] = imageSize.split('x').map(Number);
      if (w > 0 && h > 0) {
        width = w;
        height = h;
      }
    }

    try {
      const res = await chatsApi.generateImage(chat.id, {
        prompt: promptText,
        config_id: selectedImageConfigId || undefined,
        width,
        height,
        send_persona: sendPersonaInImage,
      });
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
      configId: selectedChatConfigId || undefined,
      onDelta(delta) {
        accumulated += delta;
        setStreamingText(accumulated);
      },
      onDone(doneData) {
        setStreamingText(null);
        setMessages((prev) => [...prev, doneData.assistantMessage]);
        onChatUpdated({ id: chat.id, last_message: doneData.assistantMessage.content });
        onQuotaUpdated(doneData.tokensUsed);
        chatsApi
          .get(chat.id)
          .then((res) => setContext(res.context))
          .catch(() => {});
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
      <div className="flex-1 flex items-center justify-center text-sm text-rose-400 p-4">
        {error || 'Chat thread not found.'}
      </div>
    );
  }

  const contextCount =
    (context.scenario.trim() ? 1 : 0) +
    context.pinned_facts.length +
    (context.reference_notes.trim() ? 1 : 0);

  const selectedImgCfg = imageConfigs.find((c) => c.id === selectedImageConfigId);

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-950 relative">
      <header className="px-3 sm:px-5 py-2.5 sm:py-3.5 border-b border-slate-800 bg-slate-900/80 backdrop-blur flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-2 rounded-xl bg-slate-800/80 text-slate-200 md:hidden shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>

          <PersonaAvatar
            name={persona.name}
            avatarUrl={persona.avatar_url}
            avatarEmoji={persona.avatar_emoji}
            accentColor={persona.accent_color}
            sizeClass="w-9 h-9 sm:w-10 sm:h-10"
            textClass="text-lg sm:text-xl"
            roundedClass="rounded-xl"
          />

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-bold text-white truncate">{persona.name}</h2>
              <span className="text-[11px] text-slate-400 truncate hidden lg:inline">
                • {persona.tagline}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {streamingText !== null ? (
                <span className="text-indigo-400 animate-pulse">typing...</span>
              ) : generatingImagePrompt ? (
                <span className="text-fuchsia-400 animate-pulse">creating image...</span>
              ) : (
                <span>Online</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="flex p-0.5 rounded-xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => toggleChatMode('censored')}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition ${
                chat.mode === 'censored'
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden xs:inline sm:inline">Safe</span>
            </button>
            <button
              type="button"
              onClick={() => toggleChatMode('private')}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition ${
                chat.mode === 'private'
                  ? 'bg-fuchsia-600/20 text-fuchsia-300 border border-fuchsia-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Private</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setContextOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">Context</span>
            {contextCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold">
                {contextCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3.5">
        {contextCount > 0 && (
          <div className="max-w-3xl mx-auto px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200 flex items-center justify-between gap-2">
            <span className="truncate">
              <strong className="font-semibold">Memory & Context:</strong>{' '}
              {context.scenario || `${context.pinned_facts.length} remembered facts`}
            </span>
            <button
              type="button"
              onClick={() => setContextOpen(true)}
              className="text-[11px] text-indigo-300 hover:underline shrink-0"
            >
              View
            </button>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto flex gap-2 sm:gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && (
                <div className="mt-1 hidden sm:block">
                  <PersonaAvatar
                    name={persona.name}
                    avatarUrl={persona.avatar_url}
                    avatarEmoji={persona.avatar_emoji}
                    accentColor={persona.accent_color}
                    sizeClass="w-8 h-8"
                    textClass="text-sm"
                    roundedClass="rounded-lg"
                  />
                </div>
              )}

              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-sm leading-relaxed shadow ${
                  isUser
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : 'bg-slate-900 border border-slate-800 text-slate-100 rounded-bl-sm'
                }`}
              >
                {msg.guardrail_triggered === 'playful_deflect' && (
                  <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300">
                    <Sparkles className="w-3 h-3" />
                    Playful Guardrail (Safe Mode)
                  </div>
                )}
                {msg.guardrail_triggered === 'hard_block' && (
                  <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[10px] font-semibold text-rose-300">
                    <ShieldAlert className="w-3 h-3" />
                    Safety Floor Guardrail
                  </div>
                )}

                <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                {msg.image_data_url && (
                  <div className="mt-3 rounded-xl overflow-hidden border border-slate-700 bg-slate-950">
                    <img
                      src={msg.image_data_url}
                      alt={msg.image_prompt || 'Generated visual'}
                      className="w-full max-w-md object-cover"
                    />
                    {msg.image_prompt && (
                      <div className="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-800">
                        Prompt: {msg.image_prompt}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {streamingText !== null && (
          <div className="max-w-3xl mx-auto flex gap-2 sm:gap-3 justify-start">
            <div className="mt-1 hidden sm:block">
              <PersonaAvatar
                name={persona.name}
                avatarUrl={persona.avatar_url}
                avatarEmoji={persona.avatar_emoji}
                accentColor={persona.accent_color}
                sizeClass="w-8 h-8"
                textClass="text-sm"
                roundedClass="rounded-lg"
              />
            </div>
            <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-bl-sm px-4 py-3 text-sm leading-relaxed bg-slate-900 border border-slate-800 text-slate-100">
              {streamingText ? (
                <div className="whitespace-pre-wrap break-words">{streamingText}</div>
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
          <div className="max-w-3xl mx-auto flex gap-2 sm:gap-3 justify-start">
            <div className="mt-1 hidden sm:block">
              <PersonaAvatar
                name={persona.name}
                avatarUrl={persona.avatar_url}
                avatarEmoji={persona.avatar_emoji}
                accentColor={persona.accent_color}
                sizeClass="w-8 h-8"
                textClass="text-sm"
                roundedClass="rounded-lg"
              />
            </div>
            <ImageLoadingCard
              prompt={generatingImagePrompt}
              configId={selectedImageConfigId || undefined}
            />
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
        className="px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 border-t border-slate-800 bg-slate-900/80 backdrop-blur"
      >
        <div className="max-w-3xl mx-auto flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setComposerMode('chat')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition ${
                composerMode === 'chat'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Chat
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('image')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition ${
                composerMode === 'image'
                  ? 'bg-fuchsia-600/20 text-fuchsia-300 border border-fuchsia-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Image
            </button>

            {composerMode === 'chat' && chatConfigs.length > 0 && (
              <select
                value={selectedChatConfigId}
                onChange={(e) => setSelectedChatConfigId(e.target.value)}
                aria-label="Chat API config"
                className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 focus:outline-none focus:border-indigo-500 max-w-44 truncate"
              >
                {chatConfigs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {composerMode === 'image' && (
              <>
                {imageConfigs.length > 0 && (
                  <select
                    value={selectedImageConfigId}
                    onChange={(e) => handleSelectImageConfig(e.target.value)}
                    aria-label="Image API config"
                    className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 focus:outline-none focus:border-fuchsia-500 max-w-40 truncate"
                  >
                    {imageConfigs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={imageSize}
                  onChange={(e) => setImageSize(e.target.value)}
                  aria-label="Image size"
                  className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 focus:outline-none focus:border-fuchsia-500"
                >
                  <option value="default">
                    {selectedImgCfg ? `${selectedImgCfg.width}x${selectedImgCfg.height}` : 'Default'}
                  </option>
                  {SIZE_OPTIONS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setSendPersonaInImage((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition ${
                    sendPersonaInImage
                      ? 'bg-fuchsia-600/20 border-fuchsia-500/50 text-fuchsia-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                  title="Send current chatbot persona context to image API"
                >
                  <UserCheck className="w-3 h-3" />
                  Persona
                </button>
              </>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                composerMode === 'image'
                  ? 'Describe the image...'
                  : `Message ${persona.name}...`
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl bg-slate-950 border border-slate-800 text-base sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || streamingText !== null || generatingImagePrompt !== null}
              className={`px-4 py-2.5 sm:py-3 rounded-xl font-semibold text-sm text-white inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 shrink-0 ${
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
