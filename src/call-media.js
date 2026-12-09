import { Room, RoomEvent, Track, VideoPreset } from 'livekit-client';
import { iconNode } from '../public/icons.js';

const screenSharePreset = new VideoPreset(1920,1080,7_000_000,60,'medium');

export function roundTripMs(report) {
  if (!report) return null;
  const stats = [...report.values()];
  const transport = stats.find(item => item.type === 'transport' && item.selectedCandidatePairId);
  const pair = transport ? report.get(transport.selectedCandidatePairId) :
    stats.find(item => item.type === 'candidate-pair' && item.state === 'succeeded' && item.nominated);
  const seconds = pair?.currentRoundTripTime;
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds*1000) : null;
}

export function createCall(media,update,updateLevels,cue = () => {},updateNetwork = () => {}) {
  const room = new Room({
    adaptiveStream:true,dynacast:true,webAudioMix:true,
    audioCaptureDefaults:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},
    publishDefaults:{screenShareEncoding:screenSharePreset.encoding}
  });
  const elements = new Map();
  const analyzers = new Map();
  const announcedShares = new Set();
  const participantVolumes = new Map();
  const screenVolumes = new Map();
  let deafened = false, restoreMic = false;
  let microphone, processor, filtering = false, closed = false, meter, audioContext;
  const people = () => [room.localParticipant,...room.remoteParticipants.values()];
  let networkTimer, networkGeneration = 0, sampling = false;
  async function sampleNetwork() {
    if (closed || sampling || document.hidden || room.state !== 'connected') return;
    sampling = true;
    const generation = networkGeneration;
    try {
      const manager = room.engine.pcManager;
      const reports = await Promise.allSettled([manager?.subscriber?.getStats(),manager?.publisher?.getStats()]);
      const ping = reports.flatMap(result => result.status === 'fulfilled' ? [roundTripMs(result.value)] : [])
        .find(value => value !== null);
      if (!closed && generation === networkGeneration) updateNetwork(ping ?? null);
    } catch {
      if (!closed && generation === networkGeneration) updateNetwork(null);
    } finally {
      sampling = false;
    }
  }
  function stopNetwork() {
    clearInterval(networkTimer);
    networkTimer = undefined;
    networkGeneration++;
    updateNetwork(null);
  }
  room.on(RoomEvent.ConnectionStateChanged,connection => {
    if (connection !== 'connected') return stopNetwork();
    networkTimer ??= setInterval(sampleNetwork,2500);
    void sampleNetwork();
  });
  function unlockMeters() {
    if (closed) return;
    try {
      audioContext ??= new AudioContext();
      if (audioContext.state === 'suspended') void audioContext.resume().catch(() => {});
    } catch {}
  }
  function unmonitor(id) {
    const entry = analyzers.get(id);
    entry?.source.disconnect();
    entry?.analyzer.disconnect();
    analyzers.delete(id);
  }
  function monitor(person,track) {
    if (!person?.identity || !track?.mediaStreamTrack || track.source !== Track.Source.Microphone || !audioContext) return;
    const streamTrack = track.mediaStreamTrack;
    if (analyzers.get(person.identity)?.track === streamTrack) return;
    unmonitor(person.identity);
    try {
      const source = audioContext.createMediaStreamSource(new MediaStream([streamTrack]));
      const analyzer = audioContext.createAnalyser();
      analyzer.fftSize = 256;
      source.connect(analyzer);
      analyzers.set(person.identity,{track:streamTrack,source,analyzer,samples:new Float32Array(analyzer.fftSize),
        frequencies:new Uint8Array(analyzer.frequencyBinCount)});
    } catch {}
  }
  function meterLevel(person) {
    const fallback = Number(person.audioLevel) || 0;
    const entry = analyzers.get(person.identity);
    if (!entry || audioContext.state !== 'running') return {level:fallback};
    entry.analyzer.getFloatTimeDomainData(entry.samples);
    entry.analyzer.getByteFrequencyData(entry.frequencies);
    const rms = Math.sqrt(entry.samples.reduce((energy,sample) => energy+sample*sample,0)/entry.samples.length);
    const bands = [[1,2],[2,4],[4,7],[7,12],[12,18],[18,31]].map(([from,to]) =>
      entry.frequencies.subarray(from,to).reduce((sum,value) => sum+value,0)/((to-from)*255));
    return {level:Math.max(fallback,Math.min(1,rms*3.5)),bands};
  }
  const state = () => update({
    connection:room.state,canPlay:room.canPlaybackAudio,mic:room.localParticipant.isMicrophoneEnabled,deafened,
    sharing:room.localParticipant.isScreenShareEnabled,filtering,
    participants:room.state === 'disconnected' ? [] : people().filter(person => person.identity).map(person => ({
      id:person.identity,name:person.name || 'Participante',speaking:person.isSpeaking,
      level:person.audioLevel,muted:!person.isMicrophoneEnabled,
      quality:person.connectionQuality
    }))
  });
  function attach(track,person) {
    if (elements.has(track)) return;
    const element = track.attach();
    element.playsInline = true;
    if (track.kind === Track.Kind.Video) {
      element.autoplay = true;
      element.setAttribute('aria-label','Tela compartilhada');
      const frame = document.createElement('figure');
      frame.className = 'call-screen';
      frame.dataset.presenter = person.identity;
      const caption = document.createElement('figcaption');
      const title = document.createElement('span');
      title.className = 'call-screen-name';
      title.textContent = person === room.localParticipant ? 'Sua tela' : 'Tela de '+(person?.name || 'participante');
      title.title = title.textContent;
      element.addEventListener('resize',() => {
        const {videoWidth,videoHeight} = element;
        title.title = videoWidth && videoHeight ? title.textContent+' · '+videoWidth+' × '+videoHeight : title.textContent;
      });
      const expand = document.createElement('button');
      expand.type = 'button';
      expand.className = 'button call-screen-expand';
      expand.setAttribute('aria-label',title.textContent+' em tela cheia');
      expand.title = 'Tela cheia';
      expand.append(iconNode('maximize'));
      expand.hidden = !frame.requestFullscreen;
      expand.addEventListener('click',() => {
        const action = document.fullscreenElement === frame ? document.exitFullscreen() : frame.requestFullscreen();
        void action.catch(() => {});
      });
      caption.append(title);
      if (person !== room.localParticipant) {
        const volume = document.createElement('button');
        volume.type = 'button';
        volume.className = 'button call-screen-expand';
        volume.dataset.screenVolume = '';
        volume.setAttribute('aria-label','Ajustar volume de '+title.textContent.toLowerCase());
        volume.title = 'Volume da tela';
        volume.append(iconNode('volume-2'));
        caption.append(volume);
      }
      caption.append(expand);
      frame.append(caption,element);
      media.append(frame);
      elements.set(track,{element,frame});
    } else {
      const participantId = person.identity;
      applyVolume(track,participantId);
      monitor(person,track);
      element.hidden = true;
      media.append(element);
      elements.set(track,{element,frame:element,participantId});
    }
    state();
  }
  function detach(track) {
    const entry = elements.get(track);
    if (!entry) return;
    const {element,frame} = entry;
    track.detach(element);
    for (const [id,analyzer] of analyzers) if (analyzer.track === track.mediaStreamTrack) unmonitor(id);
    frame.remove();
    elements.delete(track);
    state();
  }
  for (const event of [RoomEvent.ConnectionStateChanged,RoomEvent.ParticipantConnected,RoomEvent.ParticipantDisconnected,
    RoomEvent.ActiveSpeakersChanged,RoomEvent.TrackMuted,RoomEvent.TrackUnmuted,
    RoomEvent.ConnectionQualityChanged,RoomEvent.AudioPlaybackStatusChanged]) room.on(event,state);
  room.on(RoomEvent.ParticipantConnected,() => cue('join')).on(RoomEvent.ParticipantDisconnected,() => cue('leave'));
  function announceShare(publication) {
    if (publication.source !== Track.Source.ScreenShare || announcedShares.has(publication.trackSid)) return;
    announcedShares.add(publication.trackSid);
    cue('share');
  }
  room.on(RoomEvent.TrackPublished,announceShare);
  room.on(RoomEvent.TrackUnpublished,publication => announcedShares.delete(publication.trackSid));
  room.on(RoomEvent.TrackSubscribed,(track,publication,person) => attach(track,person)).on(RoomEvent.TrackUnsubscribed,detach);
  room.on(RoomEvent.LocalTrackPublished,publication => {
    if (publication.source === Track.Source.ScreenShare && publication.track) {
      attach(publication.track,room.localParticipant);
      elements.get(publication.track).element.muted = true;
      announceShare(publication);
    }
    state();
  });
  room.on(RoomEvent.LocalTrackUnpublished,publication => {
    announcedShares.delete(publication.trackSid);
    if (publication.track) detach(publication.track);
    for (const track of elements.keys()) if (track.source === Track.Source.ScreenShare &&
      ![...room.remoteParticipants.values()].some(person => person.getTrackPublication(Track.Source.ScreenShare)?.track === track)) detach(track);
    state();
  });
  room.on(RoomEvent.Disconnected,() => {
    clearInterval(meter);
    meter = undefined;
    microphone = processor = undefined;
    filtering = false;
    deafened = restoreMic = false;
    announcedShares.clear();
    for (const track of elements.keys()) detach(track);
    for (const id of analyzers.keys()) unmonitor(id);
    state();
  });
  function applyVolume(track,id) {
    const volumes = track.source === Track.Source.ScreenShareAudio ? screenVolumes : participantVolumes;
    track.setVolume(deafened ? 0 : (volumes.get(id) ?? 100)/100);
  }
  async function setMic(enabled) {
    unlockMeters();
    const publication = await room.localParticipant.setMicrophoneEnabled(enabled);
    if (enabled) {
      microphone = publication?.track;
      monitor(room.localParticipant,microphone);
    }
    cue(enabled ? 'unmute' : 'mute');
  }
  return {
    async join(url,token) {
      unlockMeters();
      await room.connect(url,token);
      if (closed) await room.disconnect();
      else {
        cue('join');
        if (!meter) meter = setInterval(() => {
          if (!document.hidden && room.state === 'connected') updateLevels(people().map(person => ({
            identity:person.identity,...meterLevel(person),speaking:person.isSpeaking && person.isMicrophoneEnabled
          })));
        },80);
      }
    },
    async leave() { await room.disconnect(); cue('leave'); },
    async toggleMic() {
      if (deafened) return;
      await setMic(!room.localParticipant.isMicrophoneEnabled);
      state();
    },
    async toggleDeafen() {
      if (deafened) {
        if (restoreMic) await setMic(true);
        deafened = restoreMic = false;
      } else {
        restoreMic = room.localParticipant.isMicrophoneEnabled;
        if (restoreMic) await setMic(false);
        if (closed || room.state !== 'connected') return;
        deafened = true;
      }
      for (const [track,entry] of elements) if (entry.participantId) applyVolume(track,entry.participantId);
      state();
    },
    async toggleScreen(withAudio,surface) {
      const participant = room.localParticipant;
      if (participant.isScreenShareEnabled) {
        await participant.setScreenShareEnabled(false);
        return {sharing:false,audio:false};
      }
      const {width,height,frameRate} = screenSharePreset.resolution;
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video:{displaySurface:surface,width:{ideal:width},height:{ideal:height},frameRate:{ideal:frameRate,max:frameRate}},
        audio:withAudio && surface !== 'monitor',
        systemAudio:'exclude',windowAudio:withAudio && surface === 'window' ? 'window' : 'exclude',
        selfBrowserSurface:'exclude',
        ...(surface === 'monitor' ? {} : {monitorTypeSurfaces:'exclude'})
      });
      const [video] = stream.getVideoTracks();
      const [audioTrack] = stream.getAudioTracks();
      const capturedSurface = video?.getSettings().displaySurface;
      // Chromium can fall back to "System Audio" for a window on unsupported systems.
      const isolatedAudio = surface === 'browser' || (surface === 'window' && audioTrack?.label === 'Application Audio');
      const audio = withAudio && capturedSurface === surface && isolatedAudio ? audioTrack : undefined;
      for (const track of stream.getAudioTracks()) if (track !== audio) track.stop();
      const stopTracks = () => stream.getTracks().forEach(track => track.stop());
      try {
        if (closed || room.state !== 'connected') {
          stopTracks();
          return {sharing:false,audio:false};
        }
        if (!video) throw Error('O navegador não retornou uma imagem para compartilhar.');
        if (capturedSurface && capturedSurface !== surface) {
          throw Error('Selecione no navegador o mesmo tipo de fonte escolhido na chamada.');
        }
        video.contentHint = 'detail';
        video.addEventListener('ended',() => {
          if (!audio) return;
          audio.stop();
          void participant.unpublishTrack(audio).catch(() => {});
        },{once:true});
        await participant.publishTrack(video,{source:Track.Source.ScreenShare});
        if (audio && video.readyState === 'live') {
          await participant.publishTrack(audio,{source:Track.Source.ScreenShareAudio});
          if (video.readyState !== 'live') await participant.unpublishTrack(audio);
        }
        return {sharing:participant.isScreenShareEnabled,audio:Boolean(participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track)};
      } catch (error) {
        stopTracks();
        await Promise.allSettled([video,audio].filter(Boolean).map(track => participant.unpublishTrack(track)));
        throw error;
      }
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
    enableSound() { unlockMeters(); return room.startAudio(); },
    getVolume:(id,screen) => (screen ? screenVolumes : participantVolumes).get(id) ?? 100,
    setVolume(id,percent,screen) {
      (screen ? screenVolumes : participantVolumes).set(id,percent);
      for (const [track,entry] of elements) if (entry.participantId === id) applyVolume(track,id);
    },
    chooseMic:id => room.switchActiveDevice('audioinput',id),
    close() {
      closed = true;
      stopNetwork();
      clearInterval(meter);
      for (const id of analyzers.keys()) unmonitor(id);
      if (audioContext) void audioContext.close().catch(() => {});
      void room.disconnect().catch(() => {});
    }
  };
}
