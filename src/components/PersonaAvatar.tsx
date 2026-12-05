import React, { useState } from 'react';

interface PersonaAvatarProps {
  name: string;
  avatarUrl?: string;
  avatarEmoji: string;
  accentColor: string;
  sizeClass?: string;
  textClass?: string;
  roundedClass?: string;
}

export const PersonaAvatar: React.FC<PersonaAvatarProps> = ({
  name,
  avatarUrl,
  avatarEmoji,
  accentColor,
  sizeClass = 'w-10 h-10',
  textClass = 'text-xl',
  roundedClass = 'rounded-xl',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} ${roundedClass} object-cover shrink-0 border border-[#2a3942] shadow-sm`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${roundedClass} ${textClass} flex items-center justify-center shrink-0 shadow-inner`}
      style={{
        backgroundColor: `${accentColor}22`,
        border: `1px solid ${accentColor}55`,
      }}
    >
      {avatarEmoji}
    </div>
  );
};
