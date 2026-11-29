import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { CreateUserDto } from './create-user.dto'
import { User } from './user.entity'

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly repo: Repository<User>) {}

  async findOne(id: number) {
    const user = await this.repo.findOneBy({ id })
    if (!user) {
      throw new NotFoundException('회원을 찾을 수 없습니다.')
    }
    return user
  }

  async create(dto: CreateUserDto) {
    const exists = await this.repo.findOneBy({ email: dto.email })
    if (exists) {
      throw new ConflictException('이미 가입된 이메일입니다.')
    }
    return this.repo.save(this.repo.create(dto))
  }
}
