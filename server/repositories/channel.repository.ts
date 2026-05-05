import { Channel, IChannelRepository } from './interfaces';

type PrismaChannelDelegate = {
  findUnique(args: { where: { id: string } }): Promise<Channel | null>;
  findMany(): Promise<Channel[]>;
  create(args: { data: Omit<Channel, 'id'> }): Promise<Channel>;
  update(args: { where: { id: string }; data: Partial<Omit<Channel, 'id'>> }): Promise<Channel>;
  delete(args: { where: { id: string } }): Promise<Channel>;
};

type PrismaLike = {
  channel: PrismaChannelDelegate;
};

export class ChannelRepository implements IChannelRepository {
  constructor(private prisma: PrismaLike) {}

  async findById(id: string): Promise<Channel | null> {
    return this.prisma.channel.findUnique({ where: { id } });
  }

  async findAll(): Promise<Channel[]> {
    return this.prisma.channel.findMany();
  }

  async create(data: Omit<Channel, 'id'>): Promise<Channel> {
    return this.prisma.channel.create({ data });
  }

  async update(id: string, data: Partial<Omit<Channel, 'id'>>): Promise<Channel> {
    return this.prisma.channel.update({ where: { id }, data });
  }

  async delete(id: string): Promise<Channel> {
    return this.prisma.channel.delete({ where: { id } });
  }
}
