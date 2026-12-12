import { Redirect, useLocalSearchParams } from 'expo-router';

/** Invite deep link: vero://s/<code> or https://atherhost.online/s/<code> */
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return <Redirect href={{ pathname: '/space/discover', params: { code } } as any} />;
}
