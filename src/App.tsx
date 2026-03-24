import React, { useState, useEffect } from 'react';
import { Play, Pause, RotateCcw, Coins, Sprout, Lock, X, Clock, ArrowUpRight, Check, Store } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';

type SeedType = 'carrot' | 'tomato' | 'corn';

interface SeedInfo {
  type: SeedType;
  name: string;
  cost: number;
  reward: number;
  growTime: number; // in seconds
  reqLevel: number;
  icon: string;
  color: string;
}

const SEEDS: Record<SeedType, SeedInfo> = {
  carrot: { type: 'carrot', name: '胡萝卜', cost: 5, reward: 15, growTime: 60, reqLevel: 1, icon: '🥕', color: 'bg-orange-100 text-orange-500 border-orange-200' },
  tomato: { type: 'tomato', name: '番茄', cost: 10, reward: 30, growTime: 180, reqLevel: 2, icon: '🍅', color: 'bg-red-100 text-red-500 border-red-200' },
  corn: { type: 'corn', name: '玉米', cost: 15, reward: 50, growTime: 300, reqLevel: 3, icon: '🌽', color: 'bg-yellow-100 text-yellow-600 border-yellow-200' },
};

interface Plant {
  type: SeedType;
  plantedAt: number;
}

interface Plot {
  id: number;
  plant: Plant | null;
}

interface GameState {
  points: number;
  totalPoints: number;
  plots: Plot[];
}

const POMODORO_TIME = 25 * 60; // 25 minutes
const POMODORO_REWARD = 10;

const INITIAL_STATE: GameState = {
  points: 0,
  totalPoints: 0,
  plots: [
    { id: 1, plant: null },
    { id: 2, plant: null },
    { id: 3, plant: null },
  ],
};

function getLevel(totalPoints: number) {
  if (totalPoints >= 300) return 3;
  if (totalPoints >= 100) return 2;
  return 1;
}

function getLevelName(level: number) {
  if (level === 3) return '农场大师';
  if (level === 2) return '熟练农民';
  return '新手农民';
}

function getNextLevelPoints(level: number) {
  if (level === 1) return 100;
  if (level === 2) return 300;
  return 300;
}

export default function App() {
  const [gameState, setGameState] = useState<GameState>(() => {
    const saved = localStorage.getItem('pomodoro-farm-state');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return INITIAL_STATE;
      }
    }
    return INITIAL_STATE;
  });

  const [timeLeft, setTimeLeft] = useState(POMODORO_TIME);
  const [isActive, setIsActive] = useState(false);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [selectedPlotId, setSelectedPlotId] = useState<number | null>(null);
  const [isShopOpen, setIsShopOpen] = useState(false);

  // Save state
  useEffect(() => {
    localStorage.setItem('pomodoro-farm-state', JSON.stringify(gameState));
  }, [gameState]);

  // Update current time for plant growth
  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Pomodoro Timer logic
  useEffect(() => {
    let interval: any = null;
    if (isActive && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft((t) => t - 1);
      }, 1000);
    } else if (isActive && timeLeft === 0) {
      setIsActive(false);
      handlePomodoroComplete();
    }
    return () => clearInterval(interval);
  }, [isActive, timeLeft]);

  const handlePomodoroComplete = () => {
    setGameState((prev) => ({
      ...prev,
      points: prev.points + POMODORO_REWARD,
      totalPoints: prev.totalPoints + POMODORO_REWARD,
    }));
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#22c55e', '#ef4444', '#eab308']
    });
    toast.success(`专注完成！获得 ${POMODORO_REWARD} 积分 🍅`, {
      icon: '🎉',
      duration: 4000,
    });
    setTimeLeft(POMODORO_TIME);
  };

  const toggleTimer = () => setIsActive(!isActive);
  const resetTimer = () => {
    setIsActive(false);
    setTimeLeft(POMODORO_TIME);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const level = getLevel(gameState.totalPoints);
  const nextLevelPoints = getNextLevelPoints(level);
  const progressPercent = level === 3 ? 100 : Math.min(100, (gameState.totalPoints / nextLevelPoints) * 100);

  const handlePlotClick = (plot: Plot) => {
    const isUnlocked = level >= plot.id;
    if (!isUnlocked) {
      toast.error(`需要达到 Lv.${plot.id} 才能解锁这块菜地`);
      return;
    }

    if (!plot.plant) {
      setSelectedPlotId(plot.id);
      setIsShopOpen(true);
      return;
    }

    const seedInfo = SEEDS[plot.plant.type];
    const elapsed = (currentTime - plot.plant.plantedAt) / 1000;
    const isMature = elapsed >= seedInfo.growTime;

    if (isMature) {
      // Harvest
      setGameState((prev) => ({
        ...prev,
        points: prev.points + seedInfo.reward,
        totalPoints: prev.totalPoints + seedInfo.reward,
        plots: prev.plots.map((p) => (p.id === plot.id ? { ...p, plant: null } : p)),
      }));
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.8 },
        colors: ['#eab308', '#f97316']
      });
      toast.success(`收获了 ${seedInfo.name}！获得 ${seedInfo.reward} 积分`);
    } else {
      const remaining = Math.ceil(seedInfo.growTime - elapsed);
      toast(`作物还在生长中，还需 ${Math.ceil(remaining / 60)} 分钟`);
    }
  };

  const buyAndPlant = (seedType: SeedType) => {
    const seed = SEEDS[seedType];
    if (gameState.points < seed.cost) {
      toast.error('积分不足！');
      return;
    }
    if (level < seed.reqLevel) {
      toast.error(`需要达到 Lv.${seed.reqLevel} 才能购买`);
      return;
    }

    // If no specific plot selected, find first empty unlocked plot
    let targetPlotId = selectedPlotId;
    if (!targetPlotId) {
      const emptyPlot = gameState.plots.find(p => !p.plant && level >= p.id);
      if (!emptyPlot) {
        toast.error('没有空闲的菜地了！');
        return;
      }
      targetPlotId = emptyPlot.id;
    }

    setGameState((prev) => ({
      ...prev,
      points: prev.points - seed.cost,
      plots: prev.plots.map((p) =>
        p.id === targetPlotId
          ? { ...p, plant: { type: seedType, plantedAt: Date.now() } }
          : p
      ),
    }));
    
    setIsShopOpen(false);
    setSelectedPlotId(null);
    toast.success(`成功种植了 ${seed.name}！`);
  };

  return (
    <div className="min-h-screen bg-green-50/50 text-slate-800 font-sans pb-24 selection:bg-green-200">
      <Toaster position="top-center" />
      
      <div className="max-w-md mx-auto p-4 pt-8">
        {/* Header / Level System */}
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white p-5 rounded-3xl shadow-sm border border-green-100 mb-6"
        >
          <div className="flex justify-between items-center mb-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-green-100 rounded-2xl flex items-center justify-center text-2xl shadow-inner">
                👨‍🌾
              </div>
              <div>
                <h2 className="text-lg font-bold text-green-900 leading-tight">{getLevelName(level)}</h2>
                <p className="text-sm font-medium text-green-600">Lv. {level}</p>
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-black text-amber-500 flex items-center gap-1.5 justify-end">
                <Coins className="w-6 h-6" strokeWidth={2.5} /> 
                {gameState.points}
              </div>
              <p className="text-xs font-medium text-slate-400 mt-0.5">累计: {gameState.totalPoints}</p>
            </div>
          </div>
          
          <div className="relative pt-1">
            <div className="flex mb-2 items-center justify-between">
              <div>
                <span className="text-xs font-semibold inline-block text-green-600">
                  升级进度
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs font-semibold inline-block text-green-600">
                  {level === 3 ? 'MAX' : `${gameState.totalPoints} / ${nextLevelPoints}`}
                </span>
              </div>
            </div>
            <div className="overflow-hidden h-2.5 mb-1 text-xs flex rounded-full bg-green-100">
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: `${progressPercent}%` }}
                transition={{ duration: 1, ease: "easeOut" }}
                className="shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center bg-green-500"
              />
            </div>
          </div>
        </motion.div>

        {/* Pomodoro Timer */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1 }}
          className="bg-white p-8 rounded-[2rem] shadow-sm border border-green-100 mb-6 flex flex-col items-center relative overflow-hidden"
        >
          {/* Decorative background elements */}
          <div className="absolute -top-10 -right-10 w-32 h-32 bg-green-50 rounded-full opacity-50 blur-2xl"></div>
          <div className="absolute -bottom-10 -left-10 w-32 h-32 bg-amber-50 rounded-full opacity-50 blur-2xl"></div>
          
          <div className="relative w-56 h-56 flex items-center justify-center mb-8">
            <svg className="absolute inset-0 w-full h-full transform -rotate-90 drop-shadow-sm">
              <circle 
                cx="112" cy="112" r="100" 
                stroke="currentColor" strokeWidth="16" fill="transparent" 
                className="text-slate-50" 
              />
              <circle 
                cx="112" cy="112" r="100" 
                stroke="currentColor" strokeWidth="16" fill="transparent" 
                strokeDasharray={2 * Math.PI * 100} 
                strokeDashoffset={2 * Math.PI * 100 * (1 - timeLeft / POMODORO_TIME)} 
                strokeLinecap="round"
                className={`${isActive ? 'text-green-500' : 'text-green-400'} transition-all duration-1000 ease-linear`} 
              />
            </svg>
            <div className="flex flex-col items-center">
              <div className="text-6xl font-black text-slate-800 tabular-nums tracking-tighter">
                {formatTime(timeLeft)}
              </div>
              <div className="text-sm font-medium text-slate-400 mt-1">
                {isActive ? '专注中...' : '准备开始'}
              </div>
            </div>
          </div>
          
          <div className="flex gap-4 z-10">
            <button 
              onClick={toggleTimer} 
              className={`w-16 h-16 rounded-2xl flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                isActive 
                  ? 'bg-amber-100 text-amber-600 hover:bg-amber-200 shadow-amber-100/50' 
                  : 'bg-green-500 text-white hover:bg-green-600 shadow-green-500/30'
              }`}
            >
              {isActive ? <Pause className="w-8 h-8" fill="currentColor" /> : <Play className="w-8 h-8 ml-1" fill="currentColor" />}
            </button>
            <button 
              onClick={resetTimer} 
              className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center shadow-sm hover:bg-slate-200 active:scale-95 transition-all"
            >
              <RotateCcw className="w-7 h-7" />
            </button>
          </div>
        </motion.div>

        {/* Farm Grid */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          <div className="flex justify-between items-end mb-3 px-1">
            <h3 className="text-lg font-bold text-slate-800">我的菜地</h3>
            <span className="text-xs font-medium text-slate-400">点击空地种植</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {gameState.plots.map((plot) => {
              const isUnlocked = level >= plot.id;
              
              if (!isUnlocked) {
                return (
                  <div key={plot.id} className="aspect-square bg-slate-100 rounded-3xl flex flex-col items-center justify-center border-2 border-dashed border-slate-200">
                    <Lock className="w-6 h-6 text-slate-300 mb-2" />
                    <span className="text-[10px] font-bold text-slate-400 bg-white px-2 py-1 rounded-full shadow-sm">Lv.{plot.id} 解锁</span>
                  </div>
                );
              }

              if (!plot.plant) {
                return (
                  <button 
                    key={plot.id}
                    onClick={() => handlePlotClick(plot)} 
                    className="aspect-square bg-[#8B5A2B]/10 rounded-3xl flex flex-col items-center justify-center border-2 border-dashed border-[#8B5A2B]/20 hover:bg-[#8B5A2B]/20 transition-colors active:scale-95 group"
                  >
                    <div className="w-10 h-10 rounded-full bg-white/50 flex items-center justify-center mb-1 group-hover:scale-110 transition-transform">
                      <Sprout className="w-5 h-5 text-[#8B5A2B]/60" />
                    </div>
                    <span className="text-[10px] font-bold text-[#8B5A2B]/60">空闲</span>
                  </button>
                );
              }

              const seedInfo = SEEDS[plot.plant.type];
              const elapsed = (currentTime - plot.plant.plantedAt) / 1000;
              const progress = Math.min(1, elapsed / seedInfo.growTime);
              const isMature = progress >= 1;

              return (
                <button 
                  key={plot.id}
                  onClick={() => handlePlotClick(plot)} 
                  className={`aspect-square rounded-3xl flex flex-col items-center justify-center relative overflow-hidden transition-all active:scale-95 shadow-sm ${
                    isMature 
                      ? 'bg-green-100 border-2 border-green-400 cursor-pointer' 
                      : 'bg-[#8B5A2B]/10 border-2 border-transparent'
                  }`}
                >
                  {/* Dirt background for growing plants */}
                  {!isMature && (
                    <div className="absolute inset-0 opacity-20 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#8B5A2B] to-transparent"></div>
                  )}
                  
                  <motion.div 
                    animate={isMature ? { y: [0, -5, 0] } : {}}
                    transition={isMature ? { repeat: Infinity, duration: 2 } : {}}
                    className="text-4xl z-10 relative drop-shadow-md"
                  >
                    {isMature ? seedInfo.icon : (
                      <div className="relative">
                        <Sprout className="w-8 h-8 text-green-500" />
                        <div className="absolute -bottom-1 -right-1 text-xs">{seedInfo.icon}</div>
                      </div>
                    )}
                  </motion.div>
                  
                  {!isMature && (
                    <div className="absolute bottom-3 left-3 right-3 h-1.5 bg-white/50 rounded-full overflow-hidden backdrop-blur-sm">
                      <div className="h-full bg-green-500 rounded-full" style={{ width: `${progress * 100}%` }} />
                    </div>
                  )}
                  
                  {isMature && (
                    <div className="absolute bottom-2 text-[10px] font-black text-white bg-green-500 px-2.5 py-0.5 rounded-full shadow-sm flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> 收获
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* Floating Shop Button */}
      <div className="fixed bottom-6 left-0 right-0 flex justify-center pointer-events-none px-4 z-40">
        <button 
          onClick={() => {
            setSelectedPlotId(null);
            setIsShopOpen(true);
          }}
          className="pointer-events-auto bg-slate-800 text-white px-6 py-4 rounded-full font-bold shadow-xl shadow-slate-800/20 flex items-center gap-2 hover:bg-slate-700 active:scale-95 transition-all w-full max-w-md"
        >
          <Store className="w-5 h-5 text-amber-400" />
          <span className="flex-1 text-center">打开种子商店</span>
          <div className="bg-white/20 px-2 py-1 rounded-full text-xs flex items-center gap-1">
            <Coins className="w-3 h-3 text-amber-400" /> {gameState.points}
          </div>
        </button>
      </div>

      {/* Shop Modal */}
      <AnimatePresence>
        {isShopOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsShopOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50"
            />
            <motion.div 
              initial={{ opacity: 0, y: '100%' }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: '100%' }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed bottom-0 left-0 right-0 z-50 flex justify-center"
            >
              <div className="bg-white w-full max-w-md rounded-t-[2rem] p-6 pb-10 shadow-2xl">
                <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-6" />
                
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h3 className="text-xl font-black text-slate-800">种子商店</h3>
                    <p className="text-sm text-slate-500 font-medium mt-0.5">购买种子，种出更多积分</p>
                  </div>
                  <div className="bg-amber-100 text-amber-700 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                    <Coins className="w-4 h-4" /> {gameState.points}
                  </div>
                </div>
                
                <div className="space-y-3">
                  {Object.values(SEEDS).map(seed => {
                    const canAfford = gameState.points >= seed.cost;
                    const isLevelUnlocked = level >= seed.reqLevel;
                    
                    return (
                      <div 
                        key={seed.type} 
                        className={`flex items-center p-3 rounded-2xl border-2 transition-all ${
                          isLevelUnlocked 
                            ? 'border-slate-100 bg-white hover:border-green-200' 
                            : 'border-slate-50 bg-slate-50 opacity-60 grayscale-[0.5]'
                        }`}
                      >
                        <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-3xl border ${seed.color} shadow-sm`}>
                          {seed.icon}
                        </div>
                        <div className="ml-4 flex-1">
                          <h4 className="font-bold text-slate-800 flex items-center gap-2 text-lg">
                            {seed.name}
                            {!isLevelUnlocked && (
                              <span className="text-[10px] bg-slate-200 text-slate-500 px-2 py-0.5 rounded-full font-bold">
                                Lv.{seed.reqLevel} 解锁
                              </span>
                            )}
                          </h4>
                          <div className="text-xs font-medium text-slate-500 flex items-center gap-3 mt-1">
                            <span className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-lg">
                              <Clock className="w-3 h-3" /> {seed.growTime / 60}分钟
                            </span>
                            <span className="flex items-center gap-1 bg-green-50 text-green-600 px-2 py-1 rounded-lg">
                              <ArrowUpRight className="w-3 h-3" /> 收获 +{seed.reward}
                            </span>
                          </div>
                        </div>
                        <button 
                          disabled={!canAfford || !isLevelUnlocked}
                          onClick={() => buyAndPlant(seed.type)}
                          className={`px-4 py-3 rounded-xl font-black flex items-center gap-1.5 transition-all ${
                            canAfford && isLevelUnlocked 
                              ? 'bg-green-500 text-white hover:bg-green-600 active:scale-95 shadow-md shadow-green-500/20' 
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          <Coins className="w-4 h-4" /> {seed.cost}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
