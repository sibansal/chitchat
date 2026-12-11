import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCheck,
  Lock,
  PanelLeftOpen,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { chatsApi } from '../api/client';
import type { ChatContext, ChatMessage, ChatMode, ChatSummary, Persona } from '../types';
import {
  getUserPersonaDp,
  saveFirstPersonaDpIfMissing,
  setUserPersonaDp,
  subscribeDpUpdates,
} from '../utils/dpCache';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextBinderDrawer } from './ContextBinderDrawer';
import { ImageLightbox } from './ImageLightbox';
import { ImageLoadingCard } from './ImageLoadingCard';
import { PersonaAvatar } from './PersonaAvatar';
import { PersonaProfileDrawer } from './PersonaProfileDrawer';

interface ChatWindowProps {
  chatId: string;
  userId: string;
  userAge?: number;
  onBackMobile: () => void;
  desktopSidebarHidden?: boolean;
  onShowSidebarDesktop?: () => void;
  onChatUpdated: (updated: Partial<ChatSummary>) => void;
  onQuotaUpdated: (tokensUsed: number, imageCreditsUsed?: number) => void;
}

function formatMessageTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const INTERACTIVE_IDLE_MS = 5_000;
const INTERACTIVE_TYPING_TOO_LONG_MS = 15_000;

export const ChatWindow: React.FC<ChatWindowProps> = ({
  chatId,
  userId,
  userAge = 18,
  onBackMobile,
  desktopSidebarHidden,
  onShowSidebarDesktop,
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
  const [isSendingPhoto, setIsSendingPhoto] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [confirmDeleteMessage, setConfirmDeleteMessage] = useState<ChatMessage | null>(null);
  const [confirmPrivateMode, setConfirmPrivateMode] = useState(false);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [interactivePaused, setInteractivePaused] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setDpTick] = useState(0);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const idleSentForTurnRef = useRef(false);
  const consecutiveAutoTurnsRef = useRef(0);
  const nextTypingPingAtRef = useRef<number | null>(null);
  const typingNudgesRef = useRef(0);
  const inFlightPingRef = useRef(false);
  const activePrivateRef = useRef(false);

  useEffect(() => {
    activePrivateRef.current = chat?.mode === 'private';
  }, [chat?.id, chat?.mode]);

  useEffect(() => {
    const clearOnLeave = () => {
      if (activePrivateRef.current) {
        activePrivateRef.current = false;
        void chatsApi.clearPrivate(chatId);
        onChatUpdated({ id: chatId, mode: 'censored' });
      }
    };
    window.addEventListener('beforeunload', clearOnLeave);
    return () => {
      window.removeEventListener('beforeunload', clearOnLeave);
      clearOnLeave();
    };
  }, [chatId]);

  useEffect(() => subscribeDpUpdates(() => setDpTick((t) => t + 1)), []);

  useEffect(() => {
    let active = true;
    idleSentForTurnRef.current = false;
    consecutiveAutoTurnsRef.current = 0;
    nextTypingPingAtRef.current = null;
    typingNudgesRef.current = 0;
    inFlightPingRef.current = false;
    setInteractivePaused(false);
    setLoading(true);
    setWarning(null);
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
  }, [messages, streamingText, isSendingPhoto, warning]);

  // Track sustained typing duration without resetting on each keystroke.
  useEffect(() => {
    if (input.trim().length > 0) {
      if (nextTypingPingAtRef.current === null) {
        nextTypingPingAtRef.current = Date.now() + INTERACTIVE_TYPING_TOO_LONG_MS;
        typingNudgesRef.current = 0;
      }
    } else {
      nextTypingPingAtRef.current = null;
      typingNudgesRef.current = 0;
    }
  }, [input]);

  // Interactive mode (5s idle follow-ups, >15s typing-too-long nudges, stopper pause) & standard 30s idle check-in.
  useEffect(() => {
    if (
      loading ||
      !chat ||
      !persona ||
      (persona.is_r_rated && userAge < 18) ||
      streamingText !== null ||
      isSendingPhoto ||
      contextOpen ||
      profileOpen
    ) {
      return;
    }

    const isInteractive = Number(chat.interactive_mode ?? 0) === 1;
    const hasDraft = input.trim().length > 0;

    if (isInteractive) {
      if (interactivePaused) {
        return;
      }

      if (hasDraft) {
        // Do not auto reply while the user is typing unless typing exceeds 15 seconds.
        if (typingNudgesRef.current >= 2) {
          return;
        }
        const targetAt =
          nextTypingPingAtRef.current ?? Date.now() + INTERACTIVE_TYPING_TOO_LONG_MS;
        nextTypingPingAtRef.current = targetAt;
        const waitMs = Math.max(250, targetAt - Date.now());

        const timer = window.setTimeout(async () => {
          if (typeof document !== 'undefined' && document.hidden) return;
          if (inFlightPingRef.current) return;
          inFlightPingRef.current = true;
          typingNudgesRef.current += 1;
          nextTypingPingAtRef.current = Date.now() + INTERACTIVE_TYPING_TOO_LONG_MS;
          try {
            const res = await chatsApi.idlePing(chat.id, { trigger: 'typing_too_long' });
            if (res.reason === 'stopper' || res.conversationStopped) {
              setInteractivePaused(true);
            }
            if (!res.skipped && res.assistantMessage) {
              const reply = res.assistantMessage;
              setMessages((prev) => [...prev, reply]);
              onChatUpdated({ id: chat.id, last_message: reply.content });
              if (res.tokensUsed !== undefined) {
                onQuotaUpdated(res.tokensUsed);
              }
            }
          } catch {
            // Ignore transient Chat API errors during interactive typing check.
          } finally {
            inFlightPingRef.current = false;
          }
        }, waitMs);

        return () => window.clearTimeout(timer);
      }

      if (consecutiveAutoTurnsRef.current >= 6) {
        return;
      }

      const nextTrigger = consecutiveAutoTurnsRef.current >= 5 ? 'idle' : 'interactive';
      const timer = window.setTimeout(async () => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (inFlightPingRef.current) return;
        inFlightPingRef.current = true;
        try {
          const res = await chatsApi.idlePing(chat.id, { trigger: nextTrigger });
          if (res.reason === 'stopper' || res.conversationStopped) {
            setInteractivePaused(true);
          }
          if (!res.skipped && res.assistantMessage) {
            consecutiveAutoTurnsRef.current += 1;
            const reply = res.assistantMessage;
            setMessages((prev) => [...prev, reply]);
            onChatUpdated({ id: chat.id, last_message: reply.content });
            if (res.tokensUsed !== undefined) {
              onQuotaUpdated(res.tokensUsed);
            }
          }
        } catch {
          // Silently ignore interactive follow-up errors if Chat API is unreachable.
        } finally {
          inFlightPingRef.current = false;
        }
      }, INTERACTIVE_IDLE_MS);

      return () => window.clearTimeout(timer);
    }

    if (hasDraft || idleSentForTurnRef.current) {
      return;
    }

    const timer = window.setTimeout(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      idleSentForTurnRef.current = true;
      try {
        const res = await chatsApi.idlePing(chat.id);
        if (!res.skipped && res.assistantMessage) {
          const reply = res.assistantMessage;
          setMessages((prev) => [...prev, reply]);
          onChatUpdated({ id: chat.id, last_message: reply.content });
          if (res.tokensUsed !== undefined) {
            onQuotaUpdated(res.tokensUsed);
          }
        }
      } catch {
        // Silently ignore idle check errors if Chat API is unreachable.
      }
    }, 30_000);

    return () => window.clearTimeout(timer);
  }, [
    loading,
    chat?.id,
    chat?.interactive_mode,
    persona?.id,
    streamingText,
    isSendingPhoto,
    input,
    contextOpen,
    profileOpen,
    messages.length,
    interactivePaused,
  ]);

  async function handleDeleteMessage(messageId: string) {
    if (!chat) return;
    setError(null);
    try {
      await chatsApi.deleteMessage(chat.id, messageId);
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== messageId);
        const last = next[next.length - 1];
        onChatUpdated({ id: chat.id, last_message: last?.content ?? null });
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete message.');
    }
  }

  async function applyChatMode(nextMode: ChatMode) {
    if (!chat || chat.mode === nextMode) return;
    try {
      const res = await chatsApi.update(chat.id, { mode: nextMode });
      setChat((prev) => (prev ? { ...prev, mode: res.chat.mode } : prev));
      onChatUpdated({ id: chat.id, mode: res.chat.mode });
      if (res.privateCleared) {
        const fresh = await chatsApi.get(chat.id);
        setMessages(fresh.messages);
        const last = fresh.messages[fresh.messages.length - 1];
        onChatUpdated({ id: chat.id, mode: 'censored', last_message: last?.content ?? null });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch chat mode.');
    }
  }

  function handleModeButtonClick(nextMode: ChatMode) {
    if (!chat || chat.mode === nextMode) return;
    if (nextMode === 'private') {
      if (userAge < 18 || (persona && persona.age < 18)) {
        setError('Private mode is not allowed for users or personalities under 18.');
        return;
      }
      setConfirmPrivateMode(true);
      return;
    }
    void applyChatMode('censored');
  }

  async function handleToggleInteractiveMode() {
    if (!chat) return;
    const nextInteractive = !(Number(chat.interactive_mode ?? 0) === 1);
    setError(null);
    try {
      const res = await chatsApi.update(chat.id, { interactive_mode: nextInteractive });
      const savedFlag = res.chat.interactive_mode ?? (nextInteractive ? 1 : 0);
      setChat((prev) => (prev ? { ...prev, interactive_mode: savedFlag } : prev));
      onChatUpdated({ id: chat.id, interactive_mode: savedFlag });
      consecutiveAutoTurnsRef.current = 0;
      typingNudgesRef.current = 0;
      idleSentForTurnRef.current = false;
      setInteractivePaused(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update interactive mode.');
    }
  }

  async function handlePhotoRequest(requestText: string) {
    if (!chat || isSendingPhoto) return;
    idleSentForTurnRef.current = false;
    consecutiveAutoTurnsRef.current = 0;
    nextTypingPingAtRef.current = null;
    typingNudgesRef.current = 0;
    setInteractivePaused(false);
    setWarning(null);
    setError(null);
    setIsSendingPhoto(true);
    try {
      const res = await chatsApi.generateImage(chat.id, requestText);
      if (res.blocked && res.suppressReply) {
        setWarning(
          res.warning ??
            'Warning: This personality is under 18. Adult, sexual, explicit, or private-mode topics are not allowed.'
        );
        return;
      }
      if (res.userMessage && res.assistantMessage) {
        const userMsg = res.userMessage;
        const assistantMsg = res.assistantMessage;
        setMessages((prev) => [...prev, userMsg, assistantMsg]);
        onChatUpdated({ id: chat.id, last_message: assistantMsg.content });
        if (!res.blocked && assistantMsg.image_data_url && persona) {
          await saveFirstPersonaDpIfMissing(userId, persona.id, assistantMsg.image_data_url);
        }
        if (!res.blocked && res.creditsUsed !== undefined) {
          onQuotaUpdated(-1, res.creditsUsed);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send photo right now.');
    } finally {
      setIsSendingPhoto(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !chat || streamingText !== null || isSendingPhoto) return;

    setInput('');
    setWarning(null);
    setError(null);
    idleSentForTurnRef.current = false;
    consecutiveAutoTurnsRef.current = 0;
    nextTypingPingAtRef.current = null;
    typingNudgesRef.current = 0;
    setInteractivePaused(false);

    if (composerMode === 'image' || trimmed.toLowerCase().startsWith('/imagine ')) {
      const cleanRequest = trimmed.toLowerCase().startsWith('/imagine ')
        ? trimmed.slice(9).trim()
        : trimmed;
      if (!cleanRequest) return;
      setComposerMode('chat');
      await handlePhotoRequest(cleanRequest);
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
      onGeneratingImage() {
        setStreamingText(null);
        setIsSendingPhoto(true);
      },
      onDelta(delta) {
        accumulated += delta;
        setStreamingText(accumulated);
      },
      onWarning(warnMsg) {
        setStreamingText(null);
        setIsSendingPhoto(false);
        setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
        setWarning(warnMsg);
      },
      onDone(doneData) {
        setStreamingText(null);
        setIsSendingPhoto(false);
        if (doneData.conversationStopped) {
          setInteractivePaused(true);
        }
        setMessages((prev) => [...prev, doneData.assistantMessage]);
        onChatUpdated({
          id: chat.id,
          last_message: doneData.assistantMessage.content || '📷 Photo',
        });
        if (doneData.assistantMessage.image_data_url && persona) {
          void saveFirstPersonaDpIfMissing(
            userId,
            persona.id,
            doneData.assistantMessage.image_data_url
          );
        }
        onQuotaUpdated(doneData.tokensUsed, doneData.creditsUsed);
        chatsApi
          .get(chat.id)
          .then((res) => {
            setContext(res.context);
            setMessages(res.messages);
          })
          .catch(() => {});
      },
      onError(errMsg) {
        setStreamingText(null);
        setIsSendingPhoto(false);
        setError(errMsg);
      },
    });
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-[#8696a0] wa-wallpaper">
        Loading conversation...
      </div>
    );
  }

  if (!chat || !persona) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-rose-400 p-4 wa-wallpaper">
        {error || 'Chat thread not found.'}
      </div>
    );
  }

  const contextCount =
    (context.scenario.trim() ? 1 : 0) +
    context.pinned_facts.length +
    (context.reference_notes.trim() ? 1 : 0);

  const isRRatedBlocked = Boolean(persona.is_r_rated) && userAge < 18;
  const effectiveAvatarUrl = getUserPersonaDp(userId, persona.id) ?? persona.avatar_url;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-[#0b141a] relative">
      {/* WhatsApp Chat Header */}
      <header className="px-2.5 sm:px-4 py-2.5 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white md:hidden shrink-0"
            aria-label="Back to chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {desktopSidebarHidden && onShowSidebarDesktop && (
            <button
              type="button"
              onClick={onShowSidebarDesktop}
              className="hidden md:inline-flex p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white shrink-0"
              title="Show sidebar"
              aria-label="Show sidebar"
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="flex items-center gap-2.5 min-w-0 text-left rounded-lg px-1 py-0.5 hover:bg-[#2a3942]/60 transition"
            title={`View ${persona.name} profile`}
            aria-label={`View ${persona.name} profile`}
          >
            <PersonaAvatar
              name={persona.name}
              avatarUrl={effectiveAvatarUrl}
              avatarEmoji={persona.avatar_emoji}
              accentColor={persona.accent_color}
              sizeClass="w-10 h-10"
              textClass="text-lg"
              roundedClass="rounded-full"
            />

            <div className="min-w-0">
              <h2 className="text-[15px] font-medium text-[#e9edef] truncate leading-tight">
                {persona.name}
              </h2>
              <div className="text-xs truncate leading-tight mt-0.5">
                {streamingText !== null ? (
                  <span className="text-[#00a884] font-medium">typing...</span>
                ) : isSendingPhoto ? (
                  <span className="text-[#00a884] font-medium">taking a photo...</span>
                ) : Number(chat.interactive_mode ?? 0) === 1 ? (
                  <span className="text-[#00a884]">
                    {interactivePaused ? 'interactive paused • farewell' : 'interactive • live chat'}
                  </span>
                ) : (
                  <span className="text-[#8696a0]">online • tap for info</span>
                )}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex p-0.5 rounded-full bg-[#111b21] border border-[#2a3942]">
            <button
              type="button"
              onClick={() => handleModeButtonClick('censored')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                chat.mode === 'censored'
                  ? 'bg-[#00a884]/20 text-[#00a884]'
                  : 'text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Safe</span>
            </button>
            {userAge < 18 ? null : persona.age < 18 ? (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-medium text-amber-300/80 cursor-not-allowed"
                title="Private mode disabled for personalities under 18"
              >
                <Lock className="w-3 h-3" />
                <span className="hidden sm:inline">&lt;18 Safe</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => handleModeButtonClick('private')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                  chat.mode === 'private'
                    ? 'bg-[#00a884]/20 text-[#00a884]'
                    : 'text-[#8696a0] hover:text-[#e9edef]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Private</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleInteractiveMode}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition ${
              Number(chat.interactive_mode ?? 0) === 1
                ? 'bg-[#00a884]/20 border-[#00a884]/50 text-[#00a884]'
                : 'bg-[#111b21] border-[#2a3942] text-[#8696a0] hover:text-[#e9edef]'
            }`}
            title={
              Number(chat.interactive_mode ?? 0) === 1
                ? 'Interactive Mode ON: replies after 5s idle (or >15s typing), and pauses on bye/good night'
                : 'Enable Interactive Mode for live human-paced replies'
            }
            aria-pressed={Number(chat.interactive_mode ?? 0) === 1}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">Live</span>
            <span className="hidden sm:inline">Interactive</span>
          </button>

          <button
            type="button"
            onClick={() => setContextOpen(true)}
            className="relative p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            title="Context & Memory"
            aria-label="Context & Memory"
          >
            <BookOpen className="w-5 h-5" />
            {contextCount > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#00a884]" />
            )}
          </button>
        </div>
      </header>

      {/* WhatsApp Wallpaper Message Canvas */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-8 lg:px-14 py-4 space-y-2 wa-wallpaper">
        <div className="flex justify-center pb-1">
          <span className="px-3 py-1 rounded-lg bg-[#182229] text-[11px] font-medium text-[#8696a0] shadow-xs">
            TODAY
          </span>
        </div>

        {chat.mode === 'private' && (
          <div className="flex justify-center pb-1">
            <div className="max-w-md px-3.5 py-1.5 rounded-lg bg-[#202c33] border border-[#00a884]/40 text-[11px] text-[#00a884] flex items-center gap-1.5 shadow-xs">
              <Lock className="w-3 h-3 shrink-0" />
              <span>
                Temporary Private Session — private chats are deleted when you switch back or exit.
              </span>
            </div>
          </div>
        )}

        {isRRatedBlocked && (
          <div className="flex justify-center pb-1">
            <div className="max-w-md px-3.5 py-2 rounded-lg bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2 shadow-xs">
              <Lock className="w-4 h-4 text-rose-300 shrink-0" />
              <span>
                This personality is R-rated (18+). Chatting is disabled for users under 18.
              </span>
            </div>
          </div>
        )}

        {contextCount > 0 && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => setContextOpen(true)}
              className="max-w-md px-3.5 py-1.5 rounded-lg bg-[#182229]/95 border border-[#2a3942] text-[11px] text-[#ffd279] flex items-center gap-1.5 shadow-xs hover:bg-[#202c33]"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {context.scenario || `${context.pinned_facts.length} remembered context notes`}
              </span>
            </button>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          const prevRole = idx > 0 ? messages[idx - 1].role : null;
          const showTail = prevRole !== msg.role;
          const timeLabel = formatMessageTime(msg.created_at);

          const canDeleteMsg = !msg.id.startsWith('temp-');

          return (
            <div
              key={msg.id}
              className={`group flex items-center gap-1.5 ${isUser ? 'justify-end' : 'justify-start'} ${
                showTail ? 'pt-1.5' : ''
              }`}
            >
              {isUser && canDeleteMsg && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMessage(msg)}
                  className="opacity-65 md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded-full text-[#8696a0] hover:bg-[#202c33] hover:text-rose-400 transition shrink-0"
                  title="Delete message"
                  aria-label="Delete message"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              <div
                className={`relative max-w-[85%] sm:max-w-[70%] rounded-lg px-2.5 py-1.5 text-[14.2px] leading-[1.38] shadow-sm text-[#e9edef] ${
                  isUser
                    ? `bg-[#005c4b] ${showTail ? 'rounded-tr-none wa-tail-out' : ''}`
                    : `bg-[#202c33] ${showTail ? 'rounded-tl-none wa-tail-in' : ''}`
                }`}
              >
                {msg.guardrail_triggered === 'playful_deflect' && (
                  <div className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#111b21]/60 text-[10px] font-medium text-[#ffd279]">
                    <Sparkles className="w-3 h-3" />
                    Safe Mode
                  </div>
                )}
                {msg.guardrail_triggered === 'hard_block' && (
                  <div className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-[10px] font-medium text-rose-300">
                    <ShieldAlert className="w-3 h-3" />
                    Safety Notice
                  </div>
                )}

                {msg.image_data_url ? (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setZoomPhotoUrl(msg.image_data_url)}
                      className="relative block rounded-md overflow-hidden cursor-zoom-in focus:outline-none"
                      aria-label="Open and zoom photo"
                    >
                      <img
                        src={msg.image_data_url}
                        alt={`Photo from ${persona.name}`}
                        className="w-full max-w-xs sm:max-w-sm rounded-md object-cover"
                      />
                      <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-[#0b141a]/70 text-[10px] text-[#e9edef]">
                        {timeLabel}
                      </span>
                    </button>
                    {msg.content && (
                      <div className="px-0.5 pt-0.5 whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap break-words">
                    <span>{msg.content}</span>
                    <span className="inline-flex items-center gap-1 float-right ml-3 mt-1.5 text-[11px] text-[#ffffff99] select-none">
                      <span>{timeLabel}</span>
                      {isUser && <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />}
                    </span>
                  </div>
                )}
              </div>

              {!isUser && canDeleteMsg && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMessage(msg)}
                  className="opacity-65 md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded-full text-[#8696a0] hover:bg-[#202c33] hover:text-rose-400 transition shrink-0"
                  title="Delete message"
                  aria-label="Delete message"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {streamingText !== null && (
          <div className="flex justify-start pt-1.5">
            <div className="relative max-w-[85%] sm:max-w-[70%] rounded-lg rounded-tl-none px-3 py-2 text-[14.2px] leading-[1.38] bg-[#202c33] text-[#e9edef] shadow-sm wa-tail-in">
              {streamingText ? (
                <div className="whitespace-pre-wrap break-words">{streamingText}</div>
              ) : (
                <div className="flex items-center gap-1.5 py-1">
                  <span className="w-2 h-2 rounded-full bg-[#8696a0] animate-bounce" />
                  <span className="w-2 h-2 rounded-full bg-[#8696a0] animate-bounce [animation-delay:150ms]" />
                  <span className="w-2 h-2 rounded-full bg-[#8696a0] animate-bounce [animation-delay:300ms]" />
                </div>
              )}
            </div>
          </div>
        )}

        {isSendingPhoto && (
          <div className="flex justify-start pt-1.5">
            <ImageLoadingCard />
          </div>
        )}

        {warning && (
          <div className="flex justify-center">
            <div className="max-w-md px-3.5 py-2 rounded-lg bg-amber-950/90 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2 shadow-xs">
              <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{warning}</span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex justify-center">
            <div className="px-3.5 py-2 rounded-lg bg-rose-950/80 border border-rose-500/40 text-rose-200 text-xs">
              {error}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* WhatsApp Bottom Input Bar */}
      <form
        onSubmit={handleSend}
        className="px-2.5 sm:px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[#202c33] border-t border-[#2a3942] flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          disabled={isRRatedBlocked}
          onClick={() => setComposerMode((m) => (m === 'chat' ? 'image' : 'chat'))}
          className={`p-2.5 rounded-full transition shrink-0 disabled:opacity-40 ${
            composerMode === 'image'
              ? 'bg-[#00a884] text-[#111b21]'
              : 'text-[#8696a0] hover:bg-[#2a3942] hover:text-[#e9edef]'
          }`}
          title={composerMode === 'image' ? 'Switch to text message' : 'Ask for a photo'}
          aria-label={composerMode === 'image' ? 'Switch to text message' : 'Ask for a photo'}
        >
          <Camera className="w-5 h-5" />
        </button>

        <input
          type="text"
          disabled={isRRatedBlocked}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isRRatedBlocked
              ? 'R-rated persona restricted to ages 18+'
              : composerMode === 'image'
                ? `Ask ${persona.name} for a photo...`
                : 'Type a message'
          }
          className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-[#2a3942] text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none disabled:opacity-50"
        />

        <button
          type="submit"
          disabled={isRRatedBlocked || !input.trim() || streamingText !== null || isSendingPhoto}
          className="w-11 h-11 rounded-full bg-[#00a884] hover:bg-[#029070] text-[#111b21] flex items-center justify-center transition disabled:opacity-45 shrink-0 shadow"
          aria-label="Send"
        >
          <Send className="w-5 h-5 translate-x-0.5" />
        </button>
      </form>

      {contextOpen && (
        <ContextBinderDrawer
          chatId={chat.id}
          initialContext={context}
          onClose={() => setContextOpen(false)}
          onSaved={(next) => setContext(next)}
        />
      )}

      {profileOpen && (
        <PersonaProfileDrawer
          userId={userId}
          persona={persona}
          chatMode={chat.mode}
          onClose={() => setProfileOpen(false)}
          onZoomPhoto={(url) => setZoomPhotoUrl(url)}
          onOpenContext={() => setContextOpen(true)}
        />
      )}

      {confirmDeleteMessage && (
        <ConfirmDialog
          title="Delete Message?"
          message="Do you want to delete this message from the conversation?"
          confirmLabel="Yes, Delete"
          cancelLabel="No"
          onConfirm={() => {
            const id = confirmDeleteMessage.id;
            setConfirmDeleteMessage(null);
            void handleDeleteMessage(id);
          }}
          onCancel={() => setConfirmDeleteMessage(null)}
        />
      )}

      {confirmPrivateMode && (
        <ConfirmDialog
          title="Switch to Private Mode?"
          message="Private chat sessions are temporary. All private chats will be deleted when you switch back to Safe mode, close this chat, or sign out."
          confirmLabel="Yes, Switch to Private"
          cancelLabel="No"
          onConfirm={() => {
            setConfirmPrivateMode(false);
            void applyChatMode('private');
          }}
          onCancel={() => setConfirmPrivateMode(false)}
        />
      )}

      {zoomPhotoUrl && (
        <ImageLightbox
          src={zoomPhotoUrl}
          alt={`Photo from ${persona.name}`}
          onSetAsDp={() => {
            void setUserPersonaDp(userId, persona.id, zoomPhotoUrl);
          }}
          onClose={() => setZoomPhotoUrl(null)}
        />
      )}
    </div>
  );
};
