import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets, SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Retainwise, RetainwiseProvider, retainwiseOnStateChange, useRetainwise, type Survey
} from '@retainwise/react-native';

// Your publishable key and data region host, from retainwise · Settings · Install.
// For a local server: apiHost http://<your computer's LAN IP>:8351 and the staging pk_test_ key (php bin/keys.php show).
const KEY = process.env.EXPO_PUBLIC_RETAINWISE_KEY || 'pk_test_replace_me';
const API = process.env.EXPO_PUBLIC_RETAINWISE_API || 'https://api.retainwise.io';

type Screens = { Home: undefined; Settings: undefined };
const Stack = createNativeStackNavigator<Screens>();

// A survey payload to preview every question type without a server (nothing is saved).
const DEMO: Survey = {
  id: '00000000-0000-4000-8000-000000000000',
  version: 1,
  locale: 'en',
  org: 'Tidewell',
  appearance: { position: 'bottom-right', color: '#2846EB', radius: 12, theme: 'auto', powered_by: true },
  questions: [
    { id: 'nps', type: 'nps', text: 'How likely are you to recommend Tidewell, {{first_name | there}}?', required: true, labels: { low: 'Not likely', high: 'Very likely' } },
    { id: 'why', type: 'text', text: 'What is the main reason for your score?', placeholder: 'Tell us in a sentence or two', voice: true },
    { id: 'ease', type: 'ces', text: 'Tidewell makes it easy to get my work done.', labels: { low: 'Strongly disagree', high: 'Strongly agree' } },
    { id: 'stars', type: 'stars', text: 'How would you rate the new editor?' },
    { id: 'rate', type: 'rating', text: 'How useful are reports?', scale: 5 },
    { id: 'plan', type: 'single', text: 'Which plan are you on?', options: [{ id: 'free', label: 'Free' }, { id: 'pro', label: 'Pro' }, { id: 'team', label: 'Team' }] },
    { id: 'use', type: 'multi', text: 'What do you use Tidewell for?', options: [{ id: 'docs', label: 'Docs' }, { id: 'tasks', label: 'Tasks' }, { id: 'wiki', label: 'Wiki' }] },
    { id: 'found', type: 'yesno', text: 'Did you find what you came for?' },
    { id: 'contact', type: 'contact', text: 'Can we follow up?', fields: ['name', 'email'], privacy: 'We only use this to reply to you.' },
    { id: 'msg', type: 'message', text: 'New: exports', body: 'Export any report to CSV from the share menu.', label: 'Got it' },
    { id: 'review', type: 'button', text: 'Would you leave us a review?', label: 'Review Tidewell', url: 'https://example.com/review' },
    { id: 'thanks', type: 'thanks', text: 'Thank you!', body: 'It helps us decide what to build next.' }
  ]
};

function Home({ navigation }: NativeStackScreenProps<Screens, 'Home'>) {
  const retainwise = useRetainwise();
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.h}>retainwise example</Text>
      <Button title="Preview every question type" onPress={() => retainwise.preview(DEMO)} />
      <Button title="Show the NPS survey (force, test key only)" onPress={() => retainwise.show('nps', { force: true })} />
      <Button title='Track "Exported report"' onPress={() => retainwise.track('Exported report', { format: 'csv' })} />
      <Button title="Open Settings (a screen)" onPress={() => navigation.navigate('Settings')} />
      <Button title="Send kept answers now" onPress={() => retainwise.flush()} />
    </ScrollView>
  );
}

function Settings() {
  return (
    <View style={s.page}>
      <Text>Surveys targeted at the "Settings" screen can show here.</Text>
    </View>
  );
}

function Root() {
  const navigationRef = useNavigationContainerRef<Screens>();
  const insets = useSafeAreaInsets();
  const [signedIn, setSignedIn] = useState(true);
  // In a real app: userHash comes from your server (HMAC-SHA256 of the user id with your identity secret).
  const user = signedIn ? { id: 'demo-user-1', name: 'Ana Ruiz', email: 'ana@example.com', plan: 'pro' } : null;
  return (
    <RetainwiseProvider apiKey={KEY} apiHost={API} user={user} voiceNotes debug bottomInset={insets.bottom}>
      <NavigationContainer
        ref={navigationRef}
        onReady={() => retainwiseOnStateChange(navigationRef.getRootState())}
        onStateChange={retainwiseOnStateChange}
      >
        <Stack.Navigator>
          <Stack.Screen name="Home" component={Home} options={{ headerRight: () => <Button title={signedIn ? 'Log out' : 'Log in'} onPress={() => setSignedIn(!signedIn)} /> }} />
          <Stack.Screen name="Settings" component={Settings} />
        </Stack.Navigator>
      </NavigationContainer>
    </RetainwiseProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}

// Events, e.g. for your own analytics.
Retainwise.addListener('completed', (e) => console.log('survey completed', e.surveyId, e.responseId));

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  h: { fontSize: 22, fontWeight: '600', marginBottom: 8 }
});
