import { Room, RoomEvent, ScreenSharePresets, Track } from 'livekit-client';

export function createCall(media,update) {
  const room = new Room({
    adaptiveStream:true,dynacast:true,
    audioCaptureDefaults:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},
    publishDefaults:{screenShareEncoding:ScreenSharePresets.h1080fps15.encoding}
  });
  const elements = new Map();
  let microphone, processor, filtering = false, closed = false;
  const state = () => update({
    connection:room.state,canPlay:room.canPlaybackAudio,mic:room.localParticipant.isMicrophoneEnabled,
    sharing:room.localParticipant.isScreenShareEnabled,filtering,
    participants:room.state === 'disconnected' ? [] : [room.localParticipant,...room.remoteParticipants.values()].map(person => ({
      name:person.name || 'Participante',speaking:person.isSpeaking,muted:!person.isMicrophoneEnabled,
      quality:person.connectionQuality
    }))
  });
  function attach(track) {
    if (elements.has(track)) return;
    const element = track.attach();
    element.playsInline = true;
    if (track.kind === Track.Kind.Video) {
      element.controls = true;
      element.autoplay = true;
      element.setAttribute('aria-label','Tela compartilhada');
    }
    media.append(element);
    elements.set(track,element);
  }
  function detach(track) {
    const element = elements.get(track);
    if (!element) return;
    track.detach(element);
    element.remove();
    elements.delete(track);
  }
  for (const event of [RoomEvent.ConnectionStateChanged,RoomEvent.ParticipantConnected,RoomEvent.ParticipantDisconnected,
    RoomEvent.ActiveSpeakersChanged,RoomEvent.TrackMuted,RoomEvent.TrackUnmuted,
    RoomEvent.ConnectionQualityChanged,RoomEvent.AudioPlaybackStatusChanged]) room.on(event,state);
  room.on(RoomEvent.TrackSubscribed,attach).on(RoomEvent.TrackUnsubscribed,detach);
  room.on(RoomEvent.LocalTrackPublished,publication => {
    if (publication.source === Track.Source.ScreenShare && publication.track) {
      attach(publication.track);
      elements.get(publication.track).muted = true;
    }
    state();
  });
  room.on(RoomEvent.LocalTrackUnpublished,publication => {
    if (publication.track) detach(publication.track);
    for (const track of elements.keys()) if (track.source === Track.Source.ScreenShare &&
      ![...room.remoteParticipants.values()].some(person => person.getTrackPublication(Track.Source.ScreenShare)?.track === track)) detach(track);
    state();
  });
  room.on(RoomEvent.Disconnected,() => {
    microphone = processor = undefined;
    filtering = false;
    for (const track of elements.keys()) detach(track);
    state();
  });
  return {
    async join(url,token) {
      await room.connect(url,token);
      if (closed) await room.disconnect();
    },
    leave:() => room.disconnect(),
    async toggleMic() {
      if (room.localParticipant.isMicrophoneEnabled) {
        await room.localParticipant.setMicrophoneEnabled(false);
      } else {
        const publication = await room.localParticipant.setMicrophoneEnabled(true);
        microphone = publication?.track;
      }
      state();
    },
    toggleScreen(withAudio) {
      return room.localParticipant.setScreenShareEnabled(!room.localParticipant.isScreenShareEnabled,{
        audio:withAudio,resolution:ScreenSharePresets.h1080fps15.resolution,contentHint:'detail'
      });
    },
    async toggleFilter() {
      if (!microphone) throw Error('Ative o microfone primeiro.');
      const track = microphone;
      if (!processor) {
        const module = await import('@livekit/krisp-noise-filter');
        if (!module.isKrispNoiseFilterSupported()) throw Error('A supressão padrão está ativa. Este navegador não suporta o filtro avançado.');
        if (closed || track !== microphone) return;
        const filter = module.KrispNoiseFilter();
        await track.setProcessor(filter);
        if (closed || track !== microphone) return;
        processor = filter;
      }
      await processor.setEnabled(!filtering);
      filtering = processor.isEnabled();
      state();
    },
    enableSound:() => room.startAudio(),
    chooseMic:id => room.switchActiveDevice('audioinput',id),
    close() { closed = true; void room.disconnect().catch(() => {}); }
  };
}
