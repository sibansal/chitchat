import React, { useEffect, useState } from 'react';
import { Dices, Image as ImageIcon, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { adminApi } from '../api/client';
import type { AdminPersona } from '../types';
import { PersonaAvatar } from './PersonaAvatar';

interface AdminPersonasTabProps {
  inputCls: string;
  onPersonasChanged: () => void;
  onRequestConfirm: (opts: {
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

const COLOR_SWATCHES = ['#00a884', '#38bdf8', '#f59e0b', '#f43f5e', '#ec4899', '#a855f7'];

export const AdminPersonasTab: React.FC<AdminPersonasTabProps> = ({
  inputCls,
  onPersonasChanged,
  onRequestConfirm,
}) => {
  const [personas, setPersonas] = useState<AdminPersona[]>([]);
  const [loading, setLoading] = useState(true);

  const [generatorPrompt, setGeneratorPrompt] = useState('');
  const [generatingAll, setGeneratingAll] = useState(false);
  const [generatingPhoto, setGeneratingPhoto] = useState(false);

  const [name, setName] = useState('');
  const [gender, setGender] = useState<'woman' | 'man' | 'trans' | 'non_binary'>('woman');
  const [age, setAge] = useState<number>(24);
  const [tagline, setTagline] = useState('');
  const [bio, setBio] = useState('');
  const [traitsInput, setTraitsInput] = useState('');
  const [faceDesc, setFaceDesc] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [openerMessage, setOpenerMessage] = useState('');
  const [emoji, setEmoji] = useState('✨');
  const [accentColor, setAccentColor] = useState('#00a884');
  const [avatarUrl, setAvatarUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadPersonas() {
    setLoading(true);
    try {
      const res = await adminApi.listPersonas();
      setPersonas(res.personas);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load personas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPersonas().catch(() => {});
  }, []);

  function resetForm() {
    setName('');
    setGender('woman');
    setAge(24);
    setTagline('');
    setBio('');
    setTraitsInput('');
    setFaceDesc('');
    setSystemPrompt('');
    setOpenerMessage('');
    setEmoji('✨');
    setAccentColor('#00a884');
    setAvatarUrl('');
    setStatusMsg(null);
    setErrorMsg(null);
  }

  async function handleDiceGenerate() {
    setGeneratingAll(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await adminApi.generatePersona(generatorPrompt);
      const d = res.draft;
      setName(d.name);
      setGender(d.persona_gender);
      setAge(d.age ?? 25);
      setTagline(d.tagline);
      setBio(d.bio);
      setTraitsInput(d.traits.join(', '));
      setFaceDesc(d.face_description);
      setSystemPrompt(d.system_prompt);
      setOpenerMessage(d.opener_message);
      setEmoji(d.avatar_emoji || '✨');
      setAccentColor(d.accent_color || '#00a884');
      setAvatarUrl(d.avatar_url || '');
      if (res.imageError) {
        setStatusMsg(
          `Persona text generated! Note: Image API did not generate a photo (${res.imageError}).`
        );
      } else {
        setStatusMsg('Generated persona profile and portrait photo. Review and click Save Persona.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate persona.');
    } finally {
      setGeneratingAll(false);
    }
  }

  async function handleGeneratePhotoOnly() {
    setGeneratingPhoto(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await adminApi.generatePersonaImage({
        prompt: generatorPrompt.trim() || undefined,
        name: name.trim() || undefined,
        persona_gender: gender,
        tagline: tagline.trim() || undefined,
        face_description: faceDesc.trim() || undefined,
      });
      setAvatarUrl(res.avatar_url);
      setStatusMsg('Portrait image generated from active Image API.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate portrait image.');
    } finally {
      setGeneratingPhoto(false);
    }
  }

  async function handleSavePersona(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const traits = traitsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);

      const res = await adminApi.createPersona({
        name: name.trim(),
        persona_gender: gender,
        age: Math.max(13, Math.min(120, Math.round(age || 24))),
        tagline: tagline.trim(),
        bio: bio.trim(),
        traits,
        face_description: faceDesc.trim(),
        system_prompt: systemPrompt.trim(),
        opener_message: openerMessage.trim(),
        avatar_emoji: emoji.trim() || '✨',
        accent_color: accentColor,
        avatar_url: avatarUrl.trim(),
      });

      resetForm();
      setStatusMsg(`Added "${res.persona.name}" to personalities.`);
      await loadPersonas();
      onPersonasChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save persona.');
    } finally {
      setSaving(false);
    }
  }

  function requestDeletePersona(persona: AdminPersona) {
    onRequestConfirm({
      title: 'Delete AI Personality?',
      message: `Are you sure you want to delete "${persona.name}" and its chats?`,
      onConfirm: async () => {
        await adminApi.deletePersona(persona.id);
        await loadPersonas();
        onPersonasChanged();
      },
    });
  }

  return (
    <div className="max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Existing Personalities List */}
      <div className="lg:col-span-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#e9edef]">
            AI Personalities ({personas.length})
          </h2>
          <button
            type="button"
            onClick={resetForm}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[11px] font-semibold text-[#e9edef]"
          >
            <Plus className="w-3.5 h-3.5" />
            Blank Form
          </button>
        </div>

        <div className="space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
          {loading ? (
            <div className="p-6 text-center text-xs text-[#8696a0]">Loading personalities...</div>
          ) : (
            personas.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl bg-[#202c33] border border-[#2a3942] flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <PersonaAvatar
                    name={p.name}
                    avatarUrl={p.avatar_url}
                    avatarEmoji={p.avatar_emoji}
                    accentColor={p.accent_color}
                    sizeClass="w-11 h-11"
                    textClass="text-lg"
                    roundedClass="rounded-full"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#e9edef] truncate">
                        {p.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#111b21] border border-[#2a3942] text-[10px] text-[#aebac1]">
                        {p.persona_gender} • {p.age}y
                      </span>
                      {p.age < 18 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] text-amber-300">
                          Safe only (&lt;18)
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded bg-[#005c4b] text-[10px] text-[#e9edef]">
                        {p.creator_username ? `@${p.creator_username}` : 'Global'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8696a0] mt-0.5 truncate">{p.tagline}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => requestDeletePersona(p)}
                  className="p-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] text-[#8696a0] hover:text-rose-400 shrink-0 transition"
                  title="Delete personality"
                  aria-label={`Delete ${p.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: AI Generator + New Personality Form */}
      <div className="lg:col-span-7 space-y-5">
        <div className="p-4 rounded-2xl bg-[#111b21] border border-[#2a3942] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#e9edef] flex items-center gap-2">
                <Dices className="w-4 h-4 text-[#00a884]" />
                Generate Persona with AI
              </h3>
              <p className="text-[11px] text-[#8696a0]">
                Optional prompt fills the text form using Chat API and generates portrait photo via Image API.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={generatorPrompt}
              onChange={(e) => setGeneratorPrompt(e.target.value)}
              placeholder="Optional prompt (leave empty for random persona)..."
              className={inputCls}
            />
            <button
              type="button"
              disabled={generatingAll}
              onClick={handleDiceGenerate}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] shrink-0 disabled:opacity-50 transition"
            >
              {generatingAll ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Dices className="w-4 h-4" />
              )}
              {generatingAll ? 'Generating...' : 'Random / Fill'}
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSavePersona}
          className="p-5 sm:p-6 rounded-2xl bg-[#111b21] border border-[#2a3942] space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <PersonaAvatar
                name={name || 'New Persona'}
                avatarUrl={avatarUrl || undefined}
                avatarEmoji={emoji}
                accentColor={accentColor}
                sizeClass="w-16 h-16"
                textClass="text-2xl"
                roundedClass="rounded-full"
              />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#e9edef]">Portrait Preview</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={generatingPhoto}
                    onClick={handleGeneratePhotoOnly}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[11px] font-medium text-[#e9edef] disabled:opacity-50"
                  >
                    {generatingPhoto ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ImageIcon className="w-3 h-3 text-[#00a884]" />
                    )}
                    {generatingPhoto ? 'Creating Photo...' : 'Generate Photo'}
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#202c33] border border-[#2a3942] text-[11px] text-[#8696a0] hover:text-[#e9edef]"
                    >
                      <X className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-xl bg-[#005c4b]/40 border border-[#00a884]/40 text-xs text-[#e9edef]">
              {statusMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Naina Deshmukh"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Gender</label>
              <select
                value={gender}
                onChange={(e) =>
                  setGender(e.target.value as 'woman' | 'man' | 'trans' | 'non_binary')
                }
                className={inputCls}
              >
                <option value="woman">Woman</option>
                <option value="man">Man</option>
                <option value="trans">Trans</option>
                <option value="non_binary">Non-binary</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">
                Age {age < 18 ? '(Safe only)' : ''}
              </label>
              <input
                type="number"
                required
                min={13}
                max={120}
                value={age}
                onChange={(e) => setAge(Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#aebac1] mb-1">Tagline</label>
              <input
                type="text"
                required
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="City / vibe summary"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Badge Emoji</label>
              <input
                type="text"
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#aebac1] mb-1">Bio</label>
            <textarea
              required
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Background, hobbies, and vibe..."
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Traits (comma separated)</label>
              <input
                type="text"
                value={traitsInput}
                onChange={(e) => setTraitsInput(e.target.value)}
                placeholder="Warm, Witty, Foodie"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Accent Color</label>
              <div className="flex items-center gap-2 pt-1.5">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setAccentColor(swatch)}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      accentColor === swatch ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#aebac1] mb-1">
              Face Description (used for consistent portrait photos)
            </label>
            <input
              type="text"
              value={faceDesc}
              onChange={(e) => setFaceDesc(e.target.value)}
              placeholder="Visual facial features, hair, eyes, lighting..."
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs text-[#aebac1] mb-1">First Greeting Message</label>
            <input
              type="text"
              value={openerMessage}
              onChange={(e) => setOpenerMessage(e.target.value)}
              placeholder="Casual opener sent at start of new chat..."
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs text-[#aebac1] mb-1">System Prompt (Chat Voice)</label>
            <textarea
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="How this character speaks and reacts in conversation..."
              className={inputCls}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] transition disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Personality'}
          </button>
        </form>
      </div>
    </div>
  );
};
