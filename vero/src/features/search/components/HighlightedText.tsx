import React, { useMemo } from 'react';
import { StyleProp, Text, TextStyle } from 'react-native';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { highlightSegments } from '../searchQuery';
import { mentionSegments } from '../../messages/mentions';

/**
 * Text with the search terms highlighted (case-insensitive) in a brass wash.
 * Without a search, "@Name" mentions of known names are highlighted (stronger when it's you).
 */
export function HighlightedText({
  text,
  query,
  style,
  highlightStyle,
  numberOfLines,
  mentions,
  selfName,
}: {
  text: string;
  query?: string | null;
  style?: StyleProp<TextStyle>;
  highlightStyle?: StyleProp<TextStyle>;
  numberOfLines?: number;
  mentions?: string[];
  selfName?: string;
}) {
  const { c, f } = useTheme();
  const segments = useMemo(() => (query ? highlightSegments(text, query) : null), [text, query]);
  const mentioned = useMemo(() => (!query && mentions?.length ? mentionSegments(text, mentions) : null), [text, query, mentions]);
  if (mentioned) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {mentioned.map((s, i) =>
          s.name ? (
            <Text
              key={i}
              style={[{ fontFamily: f.semibold, color: c.accentText }, selfName && s.name === selfName ? { backgroundColor: c.accentTint2, borderRadius: 4 } : null]}
            >
              {s.text}
            </Text>
          ) : (
            s.text
          )
        )}
      </Text>
    );
  }
  if (!segments) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
    );
  }
  const hit: TextStyle = { backgroundColor: c.accentTint2, fontFamily: f.semibold, borderRadius: 4 };
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {segments.map((s, i) =>
        s.match ? (
          <Text key={i} style={[hit, highlightStyle]}>
            {s.text}
          </Text>
        ) : (
          s.text
        )
      )}
    </Text>
  );
}
