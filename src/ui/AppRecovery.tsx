import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from './components';
import { colors } from './theme';

export default class AppRecovery extends React.Component<React.PropsWithChildren, { failed: boolean; attempt: number }> {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return <SafeAreaView style={styles.screen}>
        <View style={styles.content}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>Restart the app interface to recover. Saved local records are not cleared. Only edits that had not finished saving may be missing.</Text>
          <ActionButton label="Restart interface" onPress={() => this.setState(state => ({ failed: false, attempt: state.attempt + 1 }))} />
        </View>
      </SafeAreaView>;
    }
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}
const styles = StyleSheet.create({
  screen: { flex:1, backgroundColor:colors.background, justifyContent:'center' },
  content: { padding:24, gap:16, maxWidth:500, width:'100%', alignSelf:'center' },
  title: { color:colors.ink, fontSize:25, fontWeight:'800' },
  body: { color:colors.muted, fontSize:15, lineHeight:23 },
});
