import React from 'react'
import { Copy, Trash2, FileText, FolderOpen } from 'lucide-react'
import {
  Button,
  Header,
  MenuItem,
  MenuSeparator,
  PanelIcon
} from '@renderer/shared/components'
import { SectionCard } from '../components/SectionCard'

export function ComponentSection(): React.ReactNode {
  const noop = (): void => {}

  return (
    <SectionCard title="Components" description="Shared UI components with all variants and states">
      <div className="flex flex-col gap-8">
        {/* Button */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Button</h3>
          <div className="flex flex-col gap-4">
            {/* Variants */}
            <div>
              <p className="text-xs text-muted-text mb-2">Variants</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="default">Default</Button>
                <Button variant="destructive">Destructive</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="link">Link</Button>
              </div>
            </div>
            {/* Sizes */}
            <div>
              <p className="text-xs text-muted-text mb-2">Sizes</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm">Small</Button>
                <Button size="default">Default</Button>
                <Button size="lg">Large</Button>
                <Button size="icon">
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {/* Disabled */}
            <div>
              <p className="text-xs text-muted-text mb-2">Disabled</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled>Disabled</Button>
                <Button variant="outline" disabled>
                  Disabled Outline
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* MenuItem */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">MenuItem & MenuSeparator</h3>
          <div className="w-64 rounded-xl border border-black/[0.06] bg-white p-1.5">
            <MenuItem
              icon={<Copy className="w-4 h-4" />}
              label="Copy"
              shortcut="⌘C"
              onClick={noop}
            />
            <MenuItem
              icon={<FileText className="w-4 h-4" />}
              label="Selected Item"
              selected
              onClick={noop}
            />
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 className="w-4 h-4" />}
              label="Delete"
              destructive
              onClick={noop}
            />
            <MenuItem icon={<FolderOpen className="w-4 h-4" />} label="Disabled Item" disabled />
          </div>
        </div>

        {/* PanelIcon */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">PanelIcon</h3>
          <div className="flex flex-col gap-5">
            {/* Per-panel previews */}
            <div className="grid grid-cols-3 gap-4">
              {/* Explorer */}
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-text">Explorer (left panel)</p>
                <div className="flex items-center gap-3">
                  <div className="flex flex-col items-center gap-1">
                    <button className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors">
                      <PanelIcon side="left" isExpanded={true} size={16} />
                    </button>
                    <span className="text-[10px] text-muted-text">expanded</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                      <PanelIcon side="left" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                    </button>
                    <span className="text-[10px] text-muted-text">collapsed</span>
                  </div>
                </div>
              </div>

              {/* Editor (TabBar) */}
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-text">Editor (TabBar)</p>
                <div className="flex items-center gap-3">
                  <div className="flex flex-col items-center gap-1">
                    <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                      <PanelIcon side="left" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                    </button>
                    <span className="text-[10px] text-muted-text">left toggle</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                      <PanelIcon side="right" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                    </button>
                    <span className="text-[10px] text-muted-text">right toggle</span>
                  </div>
                </div>
              </div>

              {/* Chat */}
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-text">Chat (right panel)</p>
                <div className="flex items-center gap-3">
                  <div className="flex flex-col items-center gap-1">
                    <button className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors">
                      <PanelIcon side="right" isExpanded={true} size={16} />
                    </button>
                    <span className="text-[10px] text-muted-text">expanded</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                      <PanelIcon side="right" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                    </button>
                    <span className="text-[10px] text-muted-text">collapsed</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Combined layout preview */}
            <div>
              <p className="text-xs text-muted-text mb-2">Combined layout</p>
              <div className="flex items-center h-[38px] rounded-lg border border-black/[0.06] bg-neutral-surface overflow-hidden">
                {/* Left panel toggle (Explorer expanded) */}
                <div className="flex items-center justify-end px-3 h-full border-r border-black/[0.06] bg-white/40">
                  <button className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors">
                    <PanelIcon side="left" isExpanded={true} size={16} />
                  </button>
                </div>
                {/* Center (editor area) */}
                <div className="flex-1 flex items-center justify-between px-3 h-full">
                  <span className="text-[11px] text-muted-text">Editor area</span>
                </div>
                {/* Right panel toggle (Chat expanded) */}
                <div className="flex items-center justify-start px-3 h-full border-l border-black/[0.06] bg-white/40">
                  <button className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors">
                    <PanelIcon side="right" isExpanded={true} size={16} />
                  </button>
                </div>
              </div>
              <div className="flex items-center h-[38px] rounded-lg border border-black/[0.06] bg-neutral-surface overflow-hidden mt-2">
                {/* Left collapsed toggle */}
                <div className="flex items-center px-3 h-full border-r border-black/[0.06]">
                  <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                    <PanelIcon side="left" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                  </button>
                </div>
                {/* Center (editor area) */}
                <div className="flex-1 flex items-center justify-between px-3 h-full">
                  <span className="text-[11px] text-muted-text">Both panels collapsed</span>
                </div>
                {/* Right collapsed toggle */}
                <div className="flex items-center px-3 h-full border-l border-black/[0.06]">
                  <button className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink">
                    <PanelIcon side="right" isExpanded={false} size={16} className="transition-transform duration-300 group-hover:scale-110" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Header */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Header</h3>
          <div className="rounded-xl border border-black/[0.06] overflow-hidden">
            <Header>
              <span className="text-sm font-medium">Sample Header</span>
              <span className="text-xs text-muted-text">Right content</span>
            </Header>
          </div>
        </div>
      </div>
    </SectionCard>
  )
}
