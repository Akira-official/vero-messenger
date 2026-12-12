/**
 * Permission editors.
 *  - RolePermissionList: on/off toggles for a role's base permissions (grouped, searchable).
 *  - OverwriteList: tri-state (deny / inherit / allow) per permission for channel overrides.
 * Disabled rows explain why (you can't grant what you don't have).
 */
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NONE, P, PERMISSION_GROUPS, PERMISSION_META, PermissionMeta } from '../permissions/bits';
import { Field, Hoverable, Ico, SectionLabel, ToggleRow, spacesStyles, useS } from './ui';

export function RolePermissionList({ value, onChange, grantable, isEveryone }: { value: bigint; onChange: (v: bigint) => void; grantable: bigint; isEveryone?: boolean }) {
  const S = useS();
  const styles = useStyles();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const ql = q.toLowerCase();
    return PERMISSION_GROUPS.map((g) => ({ g, items: PERMISSION_META.filter((m) => m.group === g && (!ql || m.label.toLowerCase().includes(ql) || m.description.toLowerCase().includes(ql))) })).filter((x) => x.items.length);
  }, [q]);
  return (
    <View style={{ gap: 10 }}>
      <Field placeholder="Search permissions" value={q} onChangeText={setQ} />
      <Hoverable onPress={() => onChange(NONE)} style={styles.clear} accessibilityLabel="Clear permissions">
        <Text style={styles.clearText}>Clear permissions</Text>
      </Hoverable>
      {groups.map(({ g, items }) => (
        <View key={g} style={{ gap: 2 }}>
          <SectionLabel style={{ marginTop: 8 }}>{g} Permissions</SectionLabel>
          {items.map((m) => {
            const flag = P[m.key];
            const on = (value & flag) === flag;
            const locked = (grantable & flag) !== flag || (isEveryone && m.key === 'ADMINISTRATOR');
            return (
              <View key={m.key} style={styles.permRow}>
                <ToggleRow
                  title={m.label}
                  description={locked ? `${m.description}  ·  You can’t grant this permission.` : m.description}
                  value={on}
                  danger={m.dangerous}
                  disabled={locked}
                  onChange={(v) => onChange(v ? value | flag : value & ~flag)}
                />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

type Tri = 'deny' | 'inherit' | 'allow';

export function TriState({ value, onChange, disabled }: { value: Tri; onChange: (v: Tri) => void; disabled?: boolean }) {
  const S = useS();
  const styles = useStyles();
  const opt = (v: Tri, icon: string, color: string, label: string) => (
    <Hoverable key={v} disabled={disabled} onPress={() => onChange(v)} style={[styles.tri, value === v && { backgroundColor: color }]} accessibilityLabel={label}>
      <Ico name={icon} size={15} color={value === v ? S.onDanger : S.text3} />
    </Hoverable>
  );
  return (
    <View style={styles.triWrap}>
      {opt('deny', 'close', S.danger, 'Deny')}
      {opt('inherit', 'remove', S.text3, 'Inherit')}
      {opt('allow', 'checkmark', S.success, 'Allow')}
    </View>
  );
}

export function OverwriteList({
  allow, deny, onChange, grantable, kind,
}: {
  allow: bigint;
  deny: bigint;
  onChange: (allow: bigint, deny: bigint) => void;
  grantable: bigint;
  kind: 'text' | 'voice' | 'stage' | 'category';
}) {
  const S = useS();
  const styles = useStyles();
  const [q, setQ] = useState('');
  const metas: PermissionMeta[] = useMemo(
    () =>
      PERMISSION_META.filter((m) => (kind === 'category' ? m.channel.length > 0 : m.channel.includes(kind as any))).filter((m) => !q || m.label.toLowerCase().includes(q.toLowerCase())),
    [kind, q],
  );
  return (
    <View style={{ gap: 6 }}>
      <Field placeholder="Search permissions" value={q} onChangeText={setQ} />
      {metas.map((m) => {
        const flag = P[m.key];
        const v: Tri = (allow & flag) === flag ? 'allow' : (deny & flag) === flag ? 'deny' : 'inherit';
        const locked = (grantable & flag) !== flag;
        return (
          <View key={m.key} style={styles.owRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.owTitle, m.dangerous && { color: S.danger }]}>{m.label}</Text>
              <Text style={styles.owDesc}>{m.description}</Text>
            </View>
            <TriState
              value={v}
              disabled={locked}
              onChange={(nv) => {
                let a = allow & ~flag;
                let d = deny & ~flag;
                if (nv === 'allow') a |= flag;
                if (nv === 'deny') d |= flag;
                onChange(a, d);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  clear: { alignSelf: 'flex-end' },
  clearText: { color: S.accentLight, fontWeight: '700', fontSize: 13 },
  permRow: { borderBottomWidth: 1, borderBottomColor: S.hover },
  triWrap: { flexDirection: 'row', borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: S.border },
  tri: { width: 34, height: 30, alignItems: 'center', justifyContent: 'center' },
  owRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: S.hover },
  owTitle: { color: S.text, fontSize: 14.5, fontWeight: '700' },
  owDesc: { color: S.text3, fontSize: 12.5 },
}));
